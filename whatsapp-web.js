// =============================================================================
// whatsappjs.js — Adapter do whatsapp-web.js para a API padronizada
// =============================================================================
// Este arquivo é UM DOS DOIS adapters (o outro é baileys.js).
// Ele esconde TODA a API do whatsapp-web.js atrás do contrato documentado em
// API_WHATSAPP.md. Para trocar de biblioteca basta alterar conector.js.
//
// Requer um navegador Chromium/Chrome:
//   • Windows  -> detecta automático o Chrome instalado
//   • Termux   -> detecta automático o Chromium compatível
//   • manual   -> exporte PUPPETEER_EXECUTABLE_PATH=/caminho/do/navegador
//                 e/ou PUPPETEER_EXTRA_ARGS="--flags extras"
// =============================================================================
const { Client, LocalAuth, Events } = require('whatsapp-web.js');
const fs = require('fs');
const path = require('path');
const { shouldIgnoreContact } = require('./agenda');

const BACKLOG_MAX_MESSAGES_LOAD = 10;
const BLOCKED_JIDS = ['status@broadcast', '0@c.us'];
const SESSION_DIRECTORY = path.join(__dirname, 'whatsappjs');
const SESSION_READY_MARKER = path.join(SESSION_DIRECTORY, '.authenticated');
const SESSION_READY_MARKER = path.join(SESSION_DIRECTORY, '.authenticated');

// Motivos de desconexão que NÃO devem gerar reconexão automática
const FINAL_DISCONNECT_REASONS = ['LOGOUT', 'TOS_BLOCK', 'SMB_TOS_BLOCK', 'PROXYBLOCK', 'DEPRECATED_VERSION'];

// -----------------------------------------------------------------------------
// Resolução automática do navegador
// -----------------------------------------------------------------------------
function detectAndroid() {
    return Boolean(
        process.env.TERMUX_VERSION
        || (process.env.PREFIX || '').includes('com.termux')
        || process.env.ANDROID_ROOT
        || fs.existsSync('/data/data/com.termux')
        || fs.existsSync('/system/build.prop')
    );
}

function firstExisting(paths) {
    for (const browserPath of paths) {
        try {
            if (browserPath && fs.existsSync(browserPath)) return browserPath;
        } catch { /* caminho inválido, ignora */ }
    }
    return undefined;
}

function resolveBrowser() {
    const android = detectAndroid();

    // 1. Variável de ambiente sempre vence
    if (process.env.PUPPETEER_EXECUTABLE_PATH) {
        return { browserPath: process.env.PUPPETEER_EXECUTABLE_PATH, android };
    }

    // 2. Windows: Chrome do sistema (e Edge como último recurso)
    if (process.platform === 'win32') {
        const baseDirectories = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
        const chrome = baseDirectories.map(baseDirectory => path.join(baseDirectory, 'Google', 'Chrome', 'Application', 'chrome.exe'));
        const edge = baseDirectories.map(baseDirectory => path.join(baseDirectory, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
        return { browserPath: firstExisting([...chrome, ...edge]), android };
    }

    // 3. Termux/Android: Chromium compatível
    if (android) {
        const termuxPrefix = process.env.PREFIX || '/data/data/com.termux/files/usr';
        const termuxPrefix = process.env.PREFIX || '/data/data/com.termux/files/usr';
        const browserPath = firstExisting([
            path.join(termuxPrefix, 'bin', 'chromium-browser'),
            path.join(termuxPrefix, 'bin', 'chromium'),
            '/data/data/com.termux/files/usr/bin/chromium-browser',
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
// { id, key, jid, sender, fromMe, name, text, caption, type, raw }
// tipo ∈ texto | audio | imagem | video | documento | figurinha | outro
// -----------------------------------------------------------------------------
function idToText(id) {
    if (!id) return '';
    if (typeof id === 'string') return id;
    return id._serialized || id.$1 || id.id || '';
}

const MEDIA_TYPES = {
    ptt: 'audio',
    audio: 'audio',
    image: 'imagem',
    video: 'video',
    document: 'documento',
    sticker: 'figurinha'
};

// -----------------------------------------------------------------------------
// LID -> número real (@c.us)
// Mensagens podem chegar como 123@lid, mas a agenda salva 5511...@c.us.
// Resolvemos e guardamos no arquivo para não consultar toda hora.
// -----------------------------------------------------------------------------
const LID_MAP_FILE = path.join(SESSION_DIRECTORY, 'lid-map.json');
let lidMap;
try { lidMap = JSON.parse(fs.readFileSync(LID_MAP_FILE, 'utf-8')); } catch { lidMap = {}; }

function saveLid(lid, phoneJid) {
    if (lidMap[lid] === phoneJid) return;
    lidMap[lid] = phoneJid;
    fs.mkdirSync(SESSION_DIRECTORY, { recursive: true });
    fs.writeFileSync(LID_MAP_FILE, JSON.stringify(lidMap, null, 2));
}

async function resolveJid(jid, client) {
    if (!jid || !jid.endsWith('@lid')) return jid;
    if (lidMap[jid]) return lidMap[jid];

    try {
        const contact = await client.getContactById(jid);
        const phone = contact?.number && String(contact.number);
        if (phone) {
            const phoneJid = `${phone}@c.us`;
            saveLid(jid, phoneJid);
            return phoneJid;
        }
    } catch {
        // Sem resolução: mantém o LID original.
    }

    return jid;
}

function normalizeContacts(items) {
    const contacts = [];
    const seen = new Set();
    const add = (jid, name) => {
        if (!jid || seen.has(`${jid}|${name}`)) return;
        seen.add(`${jid}|${name}`);
        contacts.push({ jid, name });
    };

    for (const contact of items || []) {
        const jid = idToText(contact.id);
        const name = contact.name || contact.pushname || contact.shortName || '';
        if (!jid) continue;
        add(jid, name);

        const number = jid.split('@')[0];
        const phone = contact.number && String(contact.number);
        if (jid.endsWith('@lid') && phone && phone !== number) {
            const phoneJid = `${phone}@c.us`;
            add(phoneJid, name);
            saveLid(jid, phoneJid);
        }

        const lid = idToText(contact.lid);
        if (jid.endsWith('@c.us') && lid) {
            const lidJid = lid.endsWith('@lid') ? lid : `${lid.split('@')[0]}@lid`;
            add(lidJid, name);
            saveLid(lidJid, jid);
        }
    }

    return contacts;
}

async function normalizeMessage(incomingMessage, client, isBacklog = false) {
    const type = incomingMessage.type === 'chat' ? 'texto' : (MEDIA_TYPES[incomingMessage.type] || 'outro');
    const raw = incomingMessage.body || '';

    let text = '';
    let caption = null;

    if (type === 'texto' || type === 'outro') {
        text = raw;
    } else if (type === 'imagem' || type === 'video') {
        caption = raw || null;
    } else if (type === 'documento') {
        caption = incomingMessage._data?.fileName || raw || null;
    }

    const messageData = incomingMessage._data || {};

    return {
        id: idToText(incomingMessage.id),
        key: incomingMessage,
        jid: await resolveJid(incomingMessage.from, client),
        sender: await resolveJid(incomingMessage.author || incomingMessage.from, client),
        fromMe: !!incomingMessage.fromMe,
        name: messageData.notifyName || messageData.pushname || 'Contato',
        text,
        caption,
        type,
        isRealtime: isBacklog || Date.now() - incomingMessage.timestamp * 1000 < 10000,
        timestamp: incomingMessage.timestamp * 1000,
        raw: incomingMessage
    };
}

async function loadBacklogMessages(client) {
    const candidates = await client.getChats();
    const chats = candidates.filter(chat => (
        !chat.isGroup
        && chat.timestamp > (global.disconnectedAt || 0)
        && chat.timestamp < global.connectedAt
        && !shouldIgnoreContact(idToText(chat.id))
        && !chat.lastMessage.fromMe
        && chat.unreadCount !== 0
    ))

    const backlogPerChat = await Promise.all(
        chats.map(async chat => {
            const limit = chat.unreadCount == -1 ? BACKLOG_MAX_MESSAGES_LOAD : chat.unreadCount;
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
 * @param {object} options
 * @param {Function} [options.requestPhoneNumber] chamado só se precisar parear;
 *                                       deve devolver o nº internacional (ex: 5511999999999)
 * @param {object} [options.events]     ver API_WHATSAPP.md
 * @returns {Promise<object>} connection (objeto opaco)
 */
async function connect({ requestPhoneNumber, events = {} }) {
    console.log('🔄 WhatsApp Web JS: Carregando sessão local...');

    const { browserPath, android } = resolveBrowser();
    console.log(browserPath
        ? `🌐 Navegador: ${browserPath}`
        : '🌐 Navegador: nenhum encontrado no sistema (o Puppeteer vai baixar o próprio).');

    const args = ['--no-sandbox', '--disable-setuid-sandbox'];
    if (android) {
        // Termux needs shared memory and GPU workarounds; keep Chromium multi-process.
        args.push('--disable-dev-shm-usage', '--disable-gpu', '--no-zygote');
    }
    if (android) {
        // Termux needs shared memory and GPU workarounds; keep Chromium multi-process.
        args.push('--disable-dev-shm-usage', '--disable-gpu', '--no-zygote');
    }
    if (process.env.PUPPETEER_EXTRA_ARGS) {
        args.push(...process.env.PUPPETEER_EXTRA_ARGS.split(' ').filter(Boolean));
    }

    // A sessão do navegador é independente dos arquivos de autenticação do Baileys.
    const sessionAuthenticated = fs.existsSync(SESSION_READY_MARKER);
    const sessionAuthenticated = fs.existsSync(SESSION_READY_MARKER);
    let pairingNumber = null;
    if (!sessionAuthenticated && typeof requestPhoneNumber === 'function') {
    if (!sessionAuthenticated && typeof requestPhoneNumber === 'function') {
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

    client.on(Events.READY, async () => {
        fs.mkdirSync(SESSION_DIRECTORY, { recursive: true });
        fs.writeFileSync(SESSION_READY_MARKER, 'authenticated');
        global.connectedAt = Date.now();

        events.connected?.();

        // O whatsapp-web.js não emite eventos de histórico/contatos durante a
        // sessão: sincroniza a agenda de uma vez, quando fica pronto.
        try {
            const contacts = normalizeContacts(await client.getContacts());
            events.contacts?.(contacts);
            events.history?.({ contacts: [], chats: 0, progress: 100, complete: true });
            events.message?.(await loadBacklogMessages(client))
        } catch (error) {
            console.error('⚠️ Erro ao sincronizar contatos:', error.message);
        }
    });

    client.on(Events.DISCONNECTED, reason => {
        const reasonText = String(reason);
        if (FINAL_DISCONNECT_REASONS.includes(reasonText)) {
            fs.rmSync(SESSION_READY_MARKER, { force: true });
        }
        if (FINAL_DISCONNECT_REASONS.includes(reasonText)) {
            fs.rmSync(SESSION_READY_MARKER, { force: true });
        }
        events.disconnected?.({
            reason: reasonText,
            ended: FINAL_DISCONNECT_REASONS.includes(reasonText)
        });
        global.disconnectedAt = Date.now();
    });

    client.on(Events.AUTHENTICATION_FAILURE, () => {
        fs.rmSync(SESSION_READY_MARKER, { force: true });
    });

    // Mensagens recebidas (o evento `message` já exclui as enviadas por nós)
    client.on(Events.MESSAGE_CREATE, async message => {
        if (!message.from || BLOCKED_JIDS.includes(message.from)) return;
        try {
            const normalized = await normalizeMessage(message, client);
            events.messages?.([normalized]);
        } catch (error) {
            console.error('⚠️ Erro ao normalizar mensagem:', error.message);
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

/** Sends a text message. `quoting` is a normalized message. */
async function sendMessage(connection, jid, text, { quoting } = {}) {
    const options = {};
    if (quoting) {
        const quotedId = idToText(quoting.id) || idToText(quoting.raw?.id);
        if (quotedId) options.quotedMessageId = quotedId;
    }
    return connection.sendMessage(jid, text, options);
}

/** Marca como lidas as mensagens normalizadas recebidas. */
async function markAsRead(connection, messages) {
    const chatIds = [...new Set((messages || []).map(message => message.jid).filter(Boolean))];
    for (const jid of chatIds) {
        try {
            await connection.sendSeen(jid);
        } catch (error) {
            console.error('⚠️ Erro ao marcar como lida:', error.message);
        }
    }
}

/** Informa ao WhatsApp que o bot está digitando no chat. */
async function startTyping(connection, jid) {
    try {
        const chat = await connection.getChatById(jid);
        await chat.sendStateTyping();
    } catch (error) {
        console.error('⚠️ Erro ao iniciar digitação:', error.message);
    }
}

/** Encerra o indicador de digitação no chat. */
async function stopTyping(connection, jid) {
    try {
        const chat = await connection.getChatById(jid);
        await chat.clearState();
    } catch (error) {
        console.error('⚠️ Erro ao parar digitação:', error.message);
    }
}

/** Espera `ms` milissegundos. */
function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** Encerra a conexão de forma limpa. */
async function disconnect(connection) {
    try {
        await connection?.destroy?.();
    } catch (error) {
        console.error('⚠️ Erro ao encerrar conexão:', error.message);
    }
}

module.exports = { connect, sendMessage, markAsRead, startTyping, stopTyping, wait, disconnect };
