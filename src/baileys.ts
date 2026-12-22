// =============================================================================
// baileys.ts — Adapter do Baileys para a API padronizada de WhatsApp
// =============================================================================
// Este arquivo é UM DOS DOIS adapters (o outro é whatsapp-web.ts).
// Ele esconde TODA a API do Baileys atrás do contrato documentado em
// API_WHATSAPP.md. Para trocar de biblioteca basta alterar config.ts.
// =============================================================================

import type { proto, WAMessage, WAMessageKey } from 'baileys' with { 'resolution-mode': 'import' };
import pino from 'pino';
import path from 'path';
import { BAILEYS_DIRECTORY } from './paths';
import type { BaileysSocket, ProtobufSize } from './types/baileys';
import type { ConnectOptions, Contact, MediaType, MessageKey, NormalizedMessage } from './types';

const BLOCKED_JIDS = ['status@broadcast', '0@c.us'];
const AUTH_DATABASE_FILE_PATH = path.join(BAILEYS_DIRECTORY, 'auth.db');
const baileys = import('baileys');

// -----------------------------------------------------------------------------
// Normalização de mensagens -> formato comum do projeto
// -----------------------------------------------------------------------------
// tipo ∈ texto | audio | imagem | video | documento | figurinha | outro
// -----------------------------------------------------------------------------

const MEDIA_TYPES: Record<string, MediaType> = {
    audioMessage: 'audio',
    imageMessage: 'imagem',
    videoMessage: 'video',
    documentMessage: 'documento',
    documentWithCaptionMessage: 'documento',
    stickerMessage: 'figurinha'
};

const TEXT_TYPES = [
    'conversation',
    'extendedTextMessage',
    'buttonsResponseMessage',
    'listResponseMessage',
    'templateButtonReplyMessage'
];

/** Tamanho de mídia do protobuf chega como number ou Long. */
function toMediaSize(value: ProtobufSize): number | null {
    if (value == null) return null;
    if (typeof value === 'number') return value;
    return value.toNumber();
}

async function normalizeMessage(rawMessage: WAMessage, upcomingType: string): Promise<NormalizedMessage> {
    const { getContentType, downloadMediaMessage } = await baileys;
    const content: proto.IMessage = rawMessage.message ?? {};
    const rawType = getContentType(content) ?? '';

    let type: MediaType = 'outro';
    if (TEXT_TYPES.includes(rawType)) type = 'texto';
    else if (MEDIA_TYPES[rawType]) type = MEDIA_TYPES[rawType];

    const text = content.conversation
        || content.extendedTextMessage?.text
        || content.buttonsResponseMessage?.selectedDisplayText
        || content.listResponseMessage?.title
        || content.templateButtonReplyMessage?.selectedDisplayText
        || '';

    let caption: string | null = null;
    let mimetype: string | null = null;
    let mediaSize: number | null = null;

    if (type === 'imagem') {
        caption = content.imageMessage?.caption || null;
        mimetype = content.imageMessage?.mimetype ?? null;
        mediaSize = toMediaSize(content.imageMessage?.fileLength);
    } else if (type === 'audio') {
        caption = null;
        mimetype = content.audioMessage?.mimetype ?? null;
        mediaSize = toMediaSize(content.audioMessage?.fileLength);
    } else if (type === 'video') {
        caption = content.videoMessage?.caption || null;
        mimetype = content.videoMessage?.mimetype ?? null;
        mediaSize = toMediaSize(content.videoMessage?.fileLength);
    } else if (type === 'documento') {
        const document = content.documentMessage || content.documentWithCaptionMessage?.message?.documentMessage;
        caption = document?.caption && document?.fileName ? `${document.caption} (${document.fileName})` : null;
        mimetype = content.documentMessage?.mimetype ?? null;
        mediaSize = toMediaSize(content.documentMessage?.fileLength);
    }

    let media: string | null = null;
    if (['audio', 'imagem', 'documento'].includes(type)) {
        const buffer = await downloadMediaMessage(rawMessage, 'buffer', {});
        media = `data:${mimetype};base64,${buffer.toString('base64')}`;
    }

    const rawTimestamp = rawMessage.messageTimestamp;
    const timestampSeconds = typeof rawTimestamp === 'object' && rawTimestamp !== null
        && typeof rawTimestamp.toNumber === 'function'
        ? rawTimestamp.toNumber()
        : Number(rawTimestamp || 0);

    return {
        id: rawMessage.key.id ?? '',
        key: {
            id: rawMessage.key.id ?? '',
            remoteJid: rawMessage.key.remoteJid,
            fromMe: rawMessage.key.fromMe,
            participant: rawMessage.key.participant,
            remoteJidAlt: rawMessage.key.remoteJidAlt
        },
        jid: rawMessage.key.remoteJid ?? '',
        sender: rawMessage.key.remoteJidAlt || rawMessage.key.participant || rawMessage.key.remoteJid || '',
        fromMe: !!rawMessage.key.fromMe,
        name: rawMessage.pushName || 'Contato',
        text,
        caption,
        type,
        media,
        mediaSize,
        isRealtime: upcomingType === 'notify',
        timestamp: timestampSeconds * 1000
    };
}

/** Contato do Baileys -> contato normalizado do projeto. */
interface BaileysContact {
    id?: string;
    name?: string | null;
    notify?: string | null;
}

function normalizeContacts(items: BaileysContact[] | undefined): Contact[] {
    return (items || [])
        .map(contact => ({
            jid: contact.id ?? '',
            // Só nome salvo na agenda do celular. "notify" é pushname (perfil) e não deve ser persistido.
            name: contact.name || ''
        }))
        .filter(contact => contact.jid && contact.name);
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
export async function connect({ requestPhoneNumber, events = {} }: ConnectOptions): Promise<BaileysSocket> {
    const {
        default: makeWASocket,
        Browsers,
        DisconnectReason,
        fetchLatestWaWebVersion,
        useSqliteAuthState
    } = await baileys;
    console.log('🔄 Baileys: Carregando sessão SQLite...');
    const { state, saveCreds } = await useSqliteAuthState({
        dbPath: AUTH_DATABASE_FILE_PATH,
        driver: 'node:sqlite'
    });

    // Pareamento interrompido deixa `me` salvo sem `registered`, o que faz o
    // Baileys tentar login (e levar 401). Limpa pra refazer o vínculo.
    if (state.creds.me && !state.creds.registered) {
        console.log('🧹 Pareamento anterior incompleto, limpando sessão...');
        delete state.creds.me;
        delete state.creds.pairingCode;
        await saveCreds();
    }

    // Sessão nova: deixa o app pedir o número no terminal
    let pairingNumber: string | null = null;
    if (!state.creds.registered && requestPhoneNumber) {
        pairingNumber = await requestPhoneNumber();
    }

    console.log('🌐 Buscando versão mais recente do WhatsApp Web...');
    const { version } = await fetchLatestWaWebVersion();
    console.log(`📡 Usando versão WA Web: ${version.join('.')}`);

    const socket = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: Browsers.ubuntu('Chrome'),
        markOnlineOnConnect: false,
        connectTimeoutMs: 60000,
        keepAliveIntervalMs: 30000,
        syncFullHistory: true
    });

    socket.ev.on('creds.update', saveCreds);

    // Código de pareamento (sem QR): pedido no evento `qr`, ponto em que o
    // socket já está pronto pra receber a solicitação
    let pairingCodeRequested = false;
    socket.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        if (qr && !pairingNumber) {
            events.qr?.(qr);
        } else if (qr && pairingNumber && !pairingCodeRequested) {
            pairingCodeRequested = true;
            try {
                const pairingCode = await socket.requestPairingCode(pairingNumber);
                events.pairingCode?.(pairingCode);
            } catch (error) {
                pairingCodeRequested = false;
                console.error('⚠️ Erro ao gerar código de pareamento:', error.message);
            }
        }

        if (connection === 'connecting') {
            events.connecting?.();
        } else if (connection === 'close') {
            const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)
                ?.output?.statusCode;
            const reason = JSON.stringify(lastDisconnect?.error) || 'Desconhecido';
            const ended = statusCode === DisconnectReason.loggedOut || statusCode === 403;
            events.disconnected?.({
                reason: `Código: ${statusCode} | Motivo: ${reason}`,
                code: statusCode,
                ended
            });
        } else if (connection === 'open') {
            events.connected?.();
        }
    });

    // Histórico de conversas e contatos
    if (events.history) {
        socket.ev.on('messaging-history.set', ({ contacts, chats, progress, isLatest }) => {
            events.history?.({
                contacts: normalizeContacts(contacts),
                chats: chats?.length || 0,
                progress: progress ?? null,
                complete: !!isLatest || progress === 100
            });
        });
    }

    const emitContacts = (contactList: Parameters<typeof normalizeContacts>[0]) =>
        events.contacts?.(normalizeContacts(contactList));
    socket.ev.on('contacts.upsert', emitContacts);
    socket.ev.on('contacts.update', emitContacts);

    // Mensagens recebidas
    socket.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify' && type !== 'append') return;

        const normalizedMessages: NormalizedMessage[] = [];
        for (const incomingMessage of messages) {
            const jid = incomingMessage.key.remoteJid;
            if (!incomingMessage.message || !jid || BLOCKED_JIDS.includes(jid)) continue;
            normalizedMessages.push(await normalizeMessage(incomingMessage, type));
        }
        if (normalizedMessages.length) {
            if (type === 'notify') {
                await events.messages?.(normalizedMessages);
            } else if (type === 'append') {
                await events.backlog?.(normalizedMessages);
            }
        }
    });

    return socket;
}

/** Envia uma mensagem de texto. `quoting` é uma mensagem normalizada. */
export async function sendMessage(
    connection: unknown,
    jid: string,
    text: string,
    { quoting }: { quoting?: NormalizedMessage } = {}
): Promise<unknown> {
    const socket = connection as BaileysSocket;
    const quoted = quoting ? ({ key: quoting.key as WAMessageKey } as WAMessage) : undefined;
    const options = quoted ? { quoted } : {};
    return socket.sendMessage(jid, { text }, options);
}

/** Marca como lidas as mensagens normalizadas recebidas. */
export async function markAsRead(connection: unknown, messages: NormalizedMessage[]): Promise<void> {
    const socket = connection as BaileysSocket;
    const keys = messages
        .map(message => message.key)
        .filter((key): key is MessageKey => !!key?.id) as WAMessageKey[];
    if (keys.length) await socket.readMessages(keys);
}

/** Informa ao WhatsApp que o bot está digitando no chat. */
export async function startTyping(connection: unknown, jid: string): Promise<void> {
    await (connection as BaileysSocket).sendPresenceUpdate('composing', jid);
}

/** Encerra o indicador de digitação no chat. */
export async function stopTyping(connection: unknown, jid: string): Promise<void> {
    await (connection as BaileysSocket).sendPresenceUpdate('paused', jid);
}

/** Espera `ms` milissegundos. */
export function wait(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** Encerra a conexão de forma limpa. */
export async function disconnect(connection: unknown): Promise<void> {
    try {
        (connection as BaileysSocket)?.end?.(undefined);
    } catch (error) {
        console.error('⚠️ Erro ao encerrar conexão:', error.message);
    }
}
