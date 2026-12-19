// =============================================================================
// whatsapp-web.ts — Adapter do whatsapp-web.js para a API padronizada
// =============================================================================
// Este arquivo é UM DOS DOIS adapters (o outro é baileys.ts).
// Ele esconde TODA a API do whatsapp-web.js atrás do contrato documentado em
// API_WHATSAPP.md. Para trocar de biblioteca basta alterar config.ts.
//
// Requer um navegador Chromium/Chrome:
//   • Windows  -> detecta automático o Chrome instalado
//   • Termux   -> detecta automático o Chromium compatível
//   • manual   -> exporte PUPPETEER_EXECUTABLE_PATH=/caminho/do/navegador
//                 e/ou PUPPETEER_EXTRA_ARGS="--flags extras"
// =============================================================================

import { Client, Events, LocalAuth, MessageTypes } from 'whatsapp-web.js';
import type { Contact as WWebJsContact, Message } from 'whatsapp-web.js';
import fs from 'fs';
import path from 'path';
import { shouldIgnoreContact } from './agenda';
import { PROJECT_ROOT } from './paths';
import type { LidMap, WWebJsConnection } from './types/whatsappjs';
import type { ConnectOptions, Contact, MediaType, MessageKey, NormalizedMessage } from './types';

const BACKLOG_MAX_MESSAGES_LOAD = 10;
const BLOCKED_JIDS = ['status@broadcast', '0@c.us', '13135550002@c.us'];
const SESSION_DIRECTORY = path.join(PROJECT_ROOT, 'whatsappjs');
const SESSION_READY_MARKER = path.join(SESSION_DIRECTORY, '.authenticated');

// Motivos de desconexão que NÃO devem gerar reconexão automática
const FINAL_DISCONNECT_REASONS = ['LOGOUT', 'TOS_BLOCK', 'SMB_TOS_BLOCK', 'PROXYBLOCK', 'DEPRECATED_VERSION'];

// Janelas de conexão usadas para filtrar o backlog ao reconectar.
let connectedAt = 0;
let disconnectedAt = 0;

// -----------------------------------------------------------------------------
// Resolução automática do navegador
// -----------------------------------------------------------------------------

function detectAndroid(): boolean {
    return Boolean(
        process.env.TERMUX_VERSION
        || (process.env.PREFIX || '').includes('com.termux')
        || process.env.ANDROID_ROOT
        || fs.existsSync('/data/data/com.termux')
        || fs.existsSync('/system/build.prop')
    );
}

function firstExisting(paths: Array<string | undefined>): string | undefined {
    for (const browserPath of paths) {
        try {
            if (browserPath && fs.existsSync(browserPath)) return browserPath;
        } catch { /* caminho inválido, ignora */ }
    }
    return undefined;
}

interface BrowserResolution {
    browserPath: string | undefined;
    android: boolean;
}

function resolveBrowser(): BrowserResolution {
    const android = detectAndroid();

    // 1. Variável de ambiente sempre vence
    if (process.env.PUPPETEER_EXECUTABLE_PATH) {
        return { browserPath: process.env.PUPPETEER_EXECUTABLE_PATH, android };
    }

    // 2. Windows: Chrome do sistema (e Edge como último recurso)
    if (process.platform === 'win32') {
        const baseDirectories = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
            .filter((directory): directory is string => Boolean(directory));
        const chrome = baseDirectories.map(directory => path.join(directory, 'Google', 'Chrome', 'Application', 'chrome.exe'));
        const edge = baseDirectories.map(directory => path.join(directory, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
        return { browserPath: firstExisting([...chrome, ...edge]), android };
    }

    // 3. Termux/Android: Chromium compatível
    if (android) {
        const termuxPrefix = process.env.PREFIX || '/data/data/com.termux/files/usr';
        const browserPath = firstExisting([
            path.join(termuxPrefix, 'bin', 'chromium-browser'),
            path.join(termuxPrefix, 'bin', 'chromium'),
            '/data/data/com.termux/files/usr/bin/chromium-browser',
            '/data/data/com.termux/files/usr/bin/chromium',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser'
        ]);
        if (browserPath) return { browserPath, android };
    }

    // 4. Linux comum
    const browserPath = firstExisting([
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/google-chrome',
        '/snap/bin/chromium'
    ]);

    // 5. Nada encontrado -> deixa o Puppeteer baixar o próprio
    return { browserPath, android };
}

// -----------------------------------------------------------------------------
// Normalização -> formato comum do projeto
// -----------------------------------------------------------------------------
// tipo ∈ texto | audio | imagem | video | documento | figurinha | outro
// -----------------------------------------------------------------------------

const MEDIA_TYPES: Record<string, MediaType> = {
    ptt: 'audio',
    audio: 'audio',
    image: 'imagem',
    video: 'video',
    document: 'documento',
    sticker: 'figurinha'
};

// `_data` é campo interno da lib (não exposto na tipagem oficial).
interface MessageInternals {
    _data?: { notifyName?: string; pushname?: string; fileName?: string };
}

// -----------------------------------------------------------------------------
// LID -> número real (@c.us)
// Mensagens podem chegar como 123@lid, mas a agenda salva 5511...@c.us.
// Resolvemos e guardamos no arquivo para não consultar toda hora.
// -----------------------------------------------------------------------------

const LID_MAP_FILE = path.join(SESSION_DIRECTORY, 'lid-map.json');
let lidMap: LidMap = loadLidMap();

function loadLidMap(): LidMap {
    try {
        return JSON.parse(fs.readFileSync(LID_MAP_FILE, 'utf-8'));
    } catch {
        return {};
    }
}

function saveLid(lid: string, phone: string): void {
    if (lidMap[lid] === phone) return;
    lidMap[lid] = phone;
    fs.mkdirSync(SESSION_DIRECTORY, { recursive: true });
    fs.writeFileSync(LID_MAP_FILE, JSON.stringify(lidMap, null, 2));
}

async function resolveJid(jid: string, client: WWebJsConnection): Promise<string> {
    if (jid.endsWith('@c.us') || !jid.endsWith('@lid')) return jid;
    if (lidMap[jid]) return lidMap[jid];

    try {
        const contact = await client.getContactById(jid);
        const phone = contact.id._serialized || contact.id.user + '@c.us';
        saveLid(jid, phone);
        return phone;
    } catch {
        // Sem resolução: mantém o LID original.
    }

    return jid;
}

async function normalizeContacts(items: WWebJsContact[], client: WWebJsConnection): Promise<Contact[]> {
    const contacts: Record<string, string> = {};
    for (const contact of Array.from(items)) {
        const jid = await resolveJid(contact.id._serialized || contact.id.user + contact.id.server, client);
        if (!jid) continue;

        // Só nome salvo na agenda do celular (isMyContact). Nunca pushname/perfil.
        const name = contact.isMyContact ? (contact.name || '') : '';
        if (name) {
            contacts[jid] = name;
        }
    }
    return Object.entries(contacts).map(([jid, name]) => ({ jid, name }));
}

async function normalizeMessage(
    incomingMessage: Message,
    client: WWebJsConnection,
    isBacklog = false
): Promise<NormalizedMessage> {
    const type: MediaType = incomingMessage.type === MessageTypes.TEXT
        ? 'texto'
        : (MEDIA_TYPES[incomingMessage.type] || 'outro');
    const raw = incomingMessage.body || '';
    const data = (incomingMessage as unknown as MessageInternals)._data || {};

    let text = '';
    let caption: string | null = null;

    if (type === 'texto' || type === 'outro') {
        text = raw;
    } else if (type === 'imagem' || type === 'video') {
        caption = raw || null;
    } else if (type === 'documento') {
        caption = data.fileName || raw || null;
    }

    let media: string | null = null;
    let mediaSize: number | null = null;
    if (['audio', 'imagem', 'documento'].includes(type)) {
        try {
            // A lib pode devolver undefined quando o download falha.
            const rawMedia = await incomingMessage.downloadMedia();
            if (rawMedia) {
                media = `data:${rawMedia.mimetype};base64,${rawMedia.data}`;
                mediaSize = rawMedia.filesize ?? null;
            }
        } catch (error) {
            const msg = (error as Error)?.message || String(error);
            console.warn('⚠️ Falha ao baixar mídia (mensagem seguirá sem mídia):', msg);
        }
    }

    return {
        id: incomingMessage.id._serialized,
        key: {
            id: incomingMessage.id._serialized,
            remoteJid: incomingMessage.from,
            fromMe: !!incomingMessage.fromMe
        },
        jid: incomingMessage.from,
        sender: await resolveJid(incomingMessage.from, client),
        fromMe: !!incomingMessage.fromMe,
        name: data.notifyName || data.pushname || 'Contato',
        text,
        caption,
        type,
        media,
        mediaSize,
        isRealtime: isBacklog ? false : Date.now() - incomingMessage.timestamp * 1000 < 10000,
        timestamp: incomingMessage.timestamp * 1000
    };
}

async function loadBacklogMessages(client: WWebJsConnection): Promise<NormalizedMessage[]> {
    const candidates = await client.getChats();
    const chats = candidates.filter(chat => (
        !chat.isGroup
        && chat.timestamp > disconnectedAt
        && chat.timestamp < connectedAt
        && (Math.floor(Date.now() / 1000) - chat.timestamp > 24 * 60 * 60) // ignora msgs com mais de 24h pra n sair respondendo igual um doido
        && !shouldIgnoreContact(chat.id._serialized)
        && (chat.lastMessage && !chat.lastMessage.fromMe)
        && chat.unreadCount !== 0
    ));

    const backlogPerChat = await Promise.all(
        chats.map(async chat => {
            const limit = chat.unreadCount === -1 ? BACKLOG_MAX_MESSAGES_LOAD : chat.unreadCount;
            const messages = await chat.fetchMessages({ limit });
            return Promise.all(messages.map(message => normalizeMessage(message, client, true)));
        })
    );

    return backlogPerChat.flat();
}

// -----------------------------------------------------------------------------
// API
// -----------------------------------------------------------------------------

/**
 * Abre a sessão e conecta.
 * - `requestPhoneNumber` é chamado só se precisar parear; deve devolver o nº
 *   internacional (ex: 5511999999999).
 * - `events` segue o contrato de API_WHATSAPP.md.
 */
export async function connect({ requestPhoneNumber, events = {} }: ConnectOptions): Promise<WWebJsConnection> {
    console.log('🔄 WhatsApp Web JS: Carregando sessão local...');

    const { browserPath, android } = resolveBrowser();
    console.log(browserPath
        ? `🌐 Navegador: ${browserPath}`
        : '🌐 Navegador: nenhum encontrado no sistema (o Puppeteer vai baixar o próprio).');

    const args = [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-sync',
        '--mute-audio',
        '--renderer-process-limit=1',
        '--disk-cache-size=1',
        '--js-flags=--max-old-space-size=384',
        ...(android ? ['--no-zygote'] : [])
    ];
    if (process.env.PUPPETEER_EXTRA_ARGS) {
        args.push(...process.env.PUPPETEER_EXTRA_ARGS.split(' ').filter(Boolean));
    }

    // A sessão do navegador é independente dos arquivos de autenticação do Baileys.
    const sessionAuthenticated = fs.existsSync(SESSION_READY_MARKER);
    let pairingNumber: string | null = null;
    if (!sessionAuthenticated && requestPhoneNumber) {
        pairingNumber = await requestPhoneNumber();
    }

    const client = new Client({
        authStrategy: new LocalAuth({ dataPath: SESSION_DIRECTORY }),
        puppeteer: {
            headless: true,
            defaultViewport: null,
            ...(browserPath ? { executablePath: browserPath } : {}),
            args
        },
        ...(pairingNumber
            ? {
                pairWithPhoneNumber: {
                    phoneNumber: pairingNumber,
                    showNotification: true,
                    intervalMs: 180000
                }
            }
            : {})
    });

    // QR ou código de pareamento
    client.on(Events.QR_RECEIVED, qr => events.qr?.(qr));
    client.on(Events.CODE_RECEIVED, code => events.pairingCode?.(code));

    // ---------------------------------------------------------------------------
    // Progresso inicial (tela de loading do WhatsApp Web)
    //
    // É o equivalente aproximado do `progress` do evento `messaging-history.set`
    // do Baileys, mas NÃO é a mesma coisa: aqui o percentual é o carregamento
    // dos chats/mensagens offline feito pelo próprio WhatsApp Web, e não a
    // sincronização de contatos/chats (esta não existe nesta biblioteca).
    //
    // Defesa total: o listener nunca propaga erro — valor inválido é ignorado
    // e qualquer exceção é apenas logada, sem derrubar a conexão.
    // `rawPercent` chega como número em runtime (a lib tipa como string).
    // ---------------------------------------------------------------------------
    let lastLoadingPercent: number | null = null;
    let loadingScreenDone = false;
    client.on(Events.LOADING_SCREEN, (rawPercent: unknown): void => {
        try {
            // Depois do READY o 100% definitivo já foi reportado; ignora atrasados.
            if (loadingScreenDone) return;

            const value = Number(rawPercent);
            if (!Number.isFinite(value)) return;

            const percent = Math.min(100, Math.max(0, Math.round(value)));
            if (percent === lastLoadingPercent) return; // sem repetição de log
            lastLoadingPercent = percent;

            events.history?.({ contacts: [], chats: 0, progress: percent, complete: false });
        } catch (error) {
            console.error('⚠️ Ignorado erro no progresso de carregamento:', (error as Error)?.message || error);
        }
    });

    client.on(Events.READY, async () => {
        fs.mkdirSync(SESSION_DIRECTORY, { recursive: true });
        fs.writeFileSync(SESSION_READY_MARKER, 'authenticated');
        connectedAt = Math.floor(Date.now() / 1000);
        loadingScreenDone = true;

        events.connected?.();
        lidMap = loadLidMap();

        // O whatsapp-web.js não emite eventos de histórico/contatos durante a
        // sessão: sincroniza a agenda de uma vez, quando fica pronto (o
        // progresso parcial veio do `loading_screen` acima).
        try {
            events.contacts?.(await normalizeContacts(await client.getContacts(), client));
            events.history?.({ contacts: [], chats: 0, progress: 100, complete: true });
            events.messages?.(await loadBacklogMessages(client));
        } catch (error) {
            console.error('⚠️ Erro ao sincronizar contatos:', error.message);
        }
    });

    client.on(Events.DISCONNECTED, reason => {
        const reasonText = String(reason);
        if (FINAL_DISCONNECT_REASONS.includes(reasonText)) {
            fs.rmSync(SESSION_READY_MARKER, { force: true });
        }
        events.disconnected?.({
            reason: reasonText,
            ended: FINAL_DISCONNECT_REASONS.includes(reasonText)
        });
        disconnectedAt = Math.floor(Date.now() / 1000);
    });

    client.on(Events.AUTHENTICATION_FAILURE, () => {
        fs.rmSync(SESSION_READY_MARKER, { force: true });
    });

    // Mensagens recebidas (o evento `message` já exclui as enviadas por nós)
    // Mensagens recebidas (o evento `message` já exclui as enviadas por nós)
    client.on(Events.MESSAGE_CREATE, async message => {
        if (!message.from || BLOCKED_JIDS.includes(message.from)) return;
        if (message.type?.toLowerCase().includes('notification')) return;
        try {
            const normalized = await normalizeMessage(message, client);
            events.messages?.([normalized]);
        } catch (error) {
            const msg = (error as Error)?.message || String(error);
            // Navegação/reload do WA Web destrói o contexto do Puppeteer; a mensagem é perdida mas a sessão segue.
            if (/Execution context was destroyed|Target closed|Session closed|Protocol error/i.test(msg)) {
                console.warn('⚠️ Mensagem ignorada (navegador do WhatsApp Web recarregou):', msg);
                return;
            }
            console.error('⚠️ Erro ao normalizar mensagem:', msg);
        }
    });

    // Start initialize() without awaiting so the connection is returned before
    // the first event can use it.
    events.connecting?.();
    client.initialize().catch(error => {
        console.error('❌ Erro ao iniciar o whatsapp-web.js:', error.message || error);
        events.disconnected?.({
            reason: `Falha ao iniciar: ${error.message || error}`,
            ended: false
        });
    });

    return client;
}

/** Envia uma mensagem de texto. `quoting` é uma mensagem normalizada. */
export async function sendMessage(
    connection: unknown,
    jid: string,
    text: string,
    { quoting }: { quoting?: NormalizedMessage } = {}
): Promise<unknown> {
    const client = connection as WWebJsConnection;
    const options: { quotedMessageId?: string } = {};
    if (quoting) {
        const quotedId = quoting.id;
        if (quotedId) options.quotedMessageId = quotedId;
    }
    return client.sendMessage(jid, text, options);
}

/** Marca como lidas as mensagens normalizadas recebidas. */
export async function markAsRead(connection: unknown, messages: NormalizedMessage[]): Promise<void> {
    const client = connection as WWebJsConnection;
    const chatIds = [...new Set(messages.map(message => message.jid).filter(Boolean))];
    for (const jid of chatIds) {
        try {
            await client.sendSeen(jid);
        } catch (error) {
            console.error('⚠️ Erro ao marcar como lida:', error.message);
        }
    }
}

/** Informa ao WhatsApp que o bot está digitando no chat. */
export async function startTyping(connection: unknown, jid: string): Promise<void> {
    try {
        const chat = await (connection as WWebJsConnection).getChatById(jid);
        await chat.sendStateTyping();
    } catch (error) {
        console.error('⚠️ Erro ao iniciar digitação:', error.message);
    }
}

/** Encerra o indicador de digitação no chat. */
export async function stopTyping(connection: unknown, jid: string): Promise<void> {
    try {
        const chat = await (connection as WWebJsConnection).getChatById(jid);
        await chat.clearState();
    } catch (error) {
        console.error('⚠️ Erro ao parar digitação:', error.message);
    }
}

/** Espera `ms` milissegundos. */
export function wait(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** Encerra a conexão de forma limpa. */
export async function disconnect(connection: unknown): Promise<void> {
    try {
        await (connection as WWebJsConnection)?.destroy?.();
    } catch (error) {
        console.error('⚠️ Erro ao encerrar conexão:', error.message);
    }
}
