"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.connect = connect;
exports.sendMessage = sendMessage;
exports.markAsRead = markAsRead;
exports.startTyping = startTyping;
exports.stopTyping = stopTyping;
exports.wait = wait;
exports.disconnect = disconnect;
const whatsapp_web_js_1 = require("whatsapp-web.js");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const agenda_1 = require("./agenda");
const paths_1 = require("./paths");
const BACKLOG_MAX_MESSAGES_LOAD = 10;
const BLOCKED_JIDS = ['status@broadcast', '0@c.us', '13135550002@c.us'];
const SESSION_DIRECTORY = path_1.default.join(paths_1.PROJECT_ROOT, 'whatsappjs');
const SESSION_READY_MARKER = path_1.default.join(SESSION_DIRECTORY, '.authenticated');
// Motivos de desconexão que NÃO devem gerar reconexão automática
const FINAL_DISCONNECT_REASONS = ['LOGOUT', 'TOS_BLOCK', 'SMB_TOS_BLOCK', 'PROXYBLOCK', 'DEPRECATED_VERSION'];
// Janelas de conexão usadas para filtrar o backlog ao reconectar.
let connectedAt = 0;
let disconnectedAt = 0;
// -----------------------------------------------------------------------------
// Resolução automática do navegador
// -----------------------------------------------------------------------------
function detectAndroid() {
    return Boolean(process.env.TERMUX_VERSION
        || (process.env.PREFIX || '').includes('com.termux')
        || process.env.ANDROID_ROOT
        || fs_1.default.existsSync('/data/data/com.termux')
        || fs_1.default.existsSync('/system/build.prop'));
}
function firstExisting(paths) {
    for (const browserPath of paths) {
        try {
            if (browserPath && fs_1.default.existsSync(browserPath))
                return browserPath;
        }
        catch { /* caminho inválido, ignora */ }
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
        const baseDirectories = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
            .filter((directory) => Boolean(directory));
        const chrome = baseDirectories.map(directory => path_1.default.join(directory, 'Google', 'Chrome', 'Application', 'chrome.exe'));
        const edge = baseDirectories.map(directory => path_1.default.join(directory, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
        return { browserPath: firstExisting([...chrome, ...edge]), android };
    }
    // 3. Termux/Android: Chromium compatível
    if (android) {
        const termuxPrefix = process.env.PREFIX || '/data/data/com.termux/files/usr';
        const browserPath = firstExisting([
            path_1.default.join(termuxPrefix, 'bin', 'chromium-browser'),
            path_1.default.join(termuxPrefix, 'bin', 'chromium'),
            '/data/data/com.termux/files/usr/bin/chromium-browser',
            '/data/data/com.termux/files/usr/bin/chromium',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser'
        ]);
        if (browserPath)
            return { browserPath, android };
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
const MEDIA_TYPES = {
    ptt: 'audio',
    audio: 'audio',
    image: 'imagem',
    video: 'video',
    document: 'documento',
    sticker: 'figurinha'
};
function idToText(id) {
    if (!id)
        return '';
    if (typeof id === 'string')
        return id;
    const serialized = id;
    return serialized._serialized || serialized.$1 || serialized.id || '';
}
// -----------------------------------------------------------------------------
// LID -> número real (@c.us)
// Mensagens podem chegar como 123@lid, mas a agenda salva 5511...@c.us.
// Resolvemos e guardamos no arquivo para não consultar toda hora.
// -----------------------------------------------------------------------------
const LID_MAP_FILE = path_1.default.join(SESSION_DIRECTORY, 'lid-map.json');
const lidMap = loadLidMap();
function loadLidMap() {
    try {
        return JSON.parse(fs_1.default.readFileSync(LID_MAP_FILE, 'utf-8'));
    }
    catch {
        return {};
    }
}
function saveLid(lid, phone) {
    if (lidMap[lid] === phone)
        return;
    lidMap[lid] = phone;
    fs_1.default.mkdirSync(SESSION_DIRECTORY, { recursive: true });
    fs_1.default.writeFileSync(LID_MAP_FILE, JSON.stringify(lidMap, null, 2));
}
async function resolveJid(jid, client) {
    if (jid.endsWith('@c.us') || !jid.endsWith('@lid'))
        return jid;
    if (lidMap[jid])
        return lidMap[jid];
    try {
        const contact = await client.getContactById(jid);
        const phone = contact.id._serialized || contact.id.user + '@c.us';
        saveLid(jid, phone);
        return phone;
    }
    catch {
        // Sem resolução: mantém o LID original.
    }
    return jid;
}
async function normalizeContacts(items, client) {
    const contacts = {};
    for (const contact of Array.from(items)) {
        const jid = await resolveJid(contact.id._serialized || contact.id.user + contact.id.server, client);
        if (!jid)
            continue;
        contacts[jid] = (0, agenda_1.getContactName)(jid) || contact.name || '';
    }
    return Object.entries(contacts).map(([jid, name]) => ({ jid, name }));
}
async function normalizeMessage(incomingMessage, client, isBacklog = false) {
    const type = incomingMessage.type === whatsapp_web_js_1.MessageTypes.TEXT
        ? 'texto'
        : (MEDIA_TYPES[incomingMessage.type] || 'outro');
    const raw = incomingMessage.body || '';
    const data = incomingMessage._data || {};
    let text = '';
    let caption = null;
    if (type === 'texto' || type === 'outro') {
        text = raw;
    }
    else if (type === 'imagem' || type === 'video') {
        caption = raw || null;
    }
    else if (type === 'documento') {
        caption = data.fileName || raw || null;
    }
    let media = null;
    let mediaSize = null;
    if (['audio', 'imagem', 'documento'].includes(type)) {
        // A lib pode devolver undefined quando o download falha (comportamento original).
        const rawMedia = (await incomingMessage.downloadMedia());
        media = `data:${rawMedia.mimetype};base64,${rawMedia.data}`;
        mediaSize = rawMedia.filesize ?? null;
    }
    return {
        id: idToText(incomingMessage.id),
        raw: incomingMessage,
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
async function loadBacklogMessages(client) {
    const candidates = await client.getChats();
    const chats = candidates.filter(chat => (!chat.isGroup
        && chat.timestamp > disconnectedAt
        && chat.timestamp < connectedAt
        && !(0, agenda_1.shouldIgnoreContact)(idToText(chat.id))
        && (chat.lastMessage && !chat.lastMessage.fromMe)
        && chat.unreadCount !== 0));
    const backlogPerChat = await Promise.all(chats.map(async (chat) => {
        const limit = chat.unreadCount === -1 ? BACKLOG_MAX_MESSAGES_LOAD : chat.unreadCount;
        const messages = await chat.fetchMessages({ limit });
        return Promise.all(messages.map(message => normalizeMessage(message, client, true)));
    }));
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
    if (process.env.PUPPETEER_EXTRA_ARGS) {
        args.push(...process.env.PUPPETEER_EXTRA_ARGS.split(' ').filter(Boolean));
    }
    // A sessão do navegador é independente dos arquivos de autenticação do Baileys.
    const sessionAuthenticated = fs_1.default.existsSync(SESSION_READY_MARKER);
    let pairingNumber = null;
    if (!sessionAuthenticated && requestPhoneNumber) {
        pairingNumber = await requestPhoneNumber();
    }
    const client = new whatsapp_web_js_1.Client({
        authStrategy: new whatsapp_web_js_1.LocalAuth({ dataPath: SESSION_DIRECTORY }),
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
    client.on(whatsapp_web_js_1.Events.QR_RECEIVED, qr => events.qr?.(qr));
    client.on(whatsapp_web_js_1.Events.CODE_RECEIVED, code => events.pairingCode?.(code));
    client.on(whatsapp_web_js_1.Events.READY, async () => {
        fs_1.default.mkdirSync(SESSION_DIRECTORY, { recursive: true });
        fs_1.default.writeFileSync(SESSION_READY_MARKER, 'authenticated');
        connectedAt = Date.now();
        events.connected?.();
        // O whatsapp-web.js não emite eventos de histórico/contatos durante a
        // sessão: sincroniza a agenda de uma vez, quando fica pronto.
        try {
            events.contacts?.(await normalizeContacts(await client.getContacts(), client));
            events.history?.({ contacts: [], chats: 0, progress: 100, complete: true });
            events.messages?.(await loadBacklogMessages(client));
        }
        catch (error) {
            console.error('⚠️ Erro ao sincronizar contatos:', error.message);
        }
    });
    client.on(whatsapp_web_js_1.Events.DISCONNECTED, reason => {
        const reasonText = String(reason);
        if (FINAL_DISCONNECT_REASONS.includes(reasonText)) {
            fs_1.default.rmSync(SESSION_READY_MARKER, { force: true });
        }
        events.disconnected?.({
            reason: reasonText,
            ended: FINAL_DISCONNECT_REASONS.includes(reasonText)
        });
        disconnectedAt = Date.now();
    });
    client.on(whatsapp_web_js_1.Events.AUTHENTICATION_FAILURE, () => {
        fs_1.default.rmSync(SESSION_READY_MARKER, { force: true });
    });
    // Mensagens recebidas (o evento `message` já exclui as enviadas por nós)
    client.on(whatsapp_web_js_1.Events.MESSAGE_CREATE, async (message) => {
        if (!message.from || BLOCKED_JIDS.includes(message.from))
            return;
        try {
            const normalized = await normalizeMessage(message, client);
            events.messages?.([normalized]);
        }
        catch (error) {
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
/** Envia uma mensagem de texto. `quoting` é uma mensagem normalizada. */
async function sendMessage(connection, jid, text, { quoting } = {}) {
    const client = connection;
    const options = {};
    if (quoting) {
        const quotedId = idToText(quoting.id) || idToText(quoting.raw?.id);
        if (quotedId)
            options.quotedMessageId = quotedId;
    }
    return client.sendMessage(jid, text, options);
}
/** Marca como lidas as mensagens normalizadas recebidas. */
async function markAsRead(connection, messages) {
    const client = connection;
    const chatIds = [...new Set(messages.map(message => message.jid).filter(Boolean))];
    for (const jid of chatIds) {
        try {
            await client.sendSeen(jid);
        }
        catch (error) {
            console.error('⚠️ Erro ao marcar como lida:', error.message);
        }
    }
}
/** Informa ao WhatsApp que o bot está digitando no chat. */
async function startTyping(connection, jid) {
    try {
        const chat = await connection.getChatById(jid);
        await chat.sendStateTyping();
    }
    catch (error) {
        console.error('⚠️ Erro ao iniciar digitação:', error.message);
    }
}
/** Encerra o indicador de digitação no chat. */
async function stopTyping(connection, jid) {
    try {
        const chat = await connection.getChatById(jid);
        await chat.clearState();
    }
    catch (error) {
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
    }
    catch (error) {
        console.error('⚠️ Erro ao encerrar conexão:', error.message);
    }
}
