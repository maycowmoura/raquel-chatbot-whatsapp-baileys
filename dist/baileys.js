"use strict";
// =============================================================================
// baileys.ts — Adapter do Baileys para a API padronizada de WhatsApp
// =============================================================================
// Este arquivo é UM DOS DOIS adapters (o outro é whatsapp-web.ts).
// Ele esconde TODA a API do Baileys atrás do contrato documentado em
// API_WHATSAPP.md. Para trocar de biblioteca basta alterar config.ts.
// =============================================================================
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
const baileys_1 = __importStar(require("baileys"));
const pino_1 = __importDefault(require("pino"));
const path_1 = __importDefault(require("path"));
const paths_1 = require("./paths");
const BLOCKED_JIDS = ['status@broadcast', '0@c.us'];
const SESSION_DIRECTORY = path_1.default.join(paths_1.PROJECT_ROOT, 'baileys', 'auth_info');
// -----------------------------------------------------------------------------
// Normalização de mensagens -> formato comum do projeto
// -----------------------------------------------------------------------------
// tipo ∈ texto | audio | imagem | video | documento | figurinha | outro
// -----------------------------------------------------------------------------
const MEDIA_TYPES = {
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
function toMediaSize(value) {
    if (value == null)
        return null;
    if (typeof value === 'number')
        return value;
    return value.toNumber();
}
async function normalizeMessage(rawMessage, upcomingType) {
    const content = rawMessage.message ?? {};
    const rawType = (0, baileys_1.getContentType)(content) ?? '';
    let type = 'outro';
    if (TEXT_TYPES.includes(rawType))
        type = 'texto';
    else if (MEDIA_TYPES[rawType])
        type = MEDIA_TYPES[rawType];
    const text = content.conversation
        || content.extendedTextMessage?.text
        || content.buttonsResponseMessage?.selectedDisplayText
        || content.listResponseMessage?.title
        || content.templateButtonReplyMessage?.selectedDisplayText
        || '';
    let caption = null;
    let mimetype = null;
    let mediaSize = null;
    if (type === 'imagem') {
        caption = content.imageMessage?.caption || null;
        mimetype = content.imageMessage?.mimetype ?? null;
        mediaSize = toMediaSize(content.imageMessage?.fileLength);
    }
    else if (type === 'video') {
        caption = content.videoMessage?.caption || null;
        mimetype = content.videoMessage?.mimetype ?? null;
        mediaSize = toMediaSize(content.videoMessage?.fileLength);
    }
    else if (type === 'documento') {
        const document = content.documentMessage
            || content.documentWithCaptionMessage?.message?.documentMessage;
        caption = document?.fileName || null;
        mimetype = content.documentMessage?.mimetype ?? null;
        mediaSize = toMediaSize(content.documentMessage?.fileLength);
    }
    let media = null;
    if (['audio', 'imagem', 'documento'].includes(type)) {
        const buffer = await (0, baileys_1.downloadMediaMessage)(rawMessage, 'buffer', {});
        media = `data:${mimetype};base64,${buffer.toString('base64')}`;
    }
    const rawTimestamp = rawMessage.messageTimestamp;
    const timestampSeconds = typeof rawTimestamp === 'object' && rawTimestamp !== null
        && typeof rawTimestamp.toNumber === 'function'
        ? rawTimestamp.toNumber()
        : Number(rawTimestamp || 0);
    return {
        id: rawMessage.key.id ?? '',
        raw: rawMessage,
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
function normalizeContacts(items) {
    return (items || []).map(contact => ({
        jid: contact.id ?? '',
        name: contact.name || contact.notify || ''
    }));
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
    console.log('🔄 Baileys: Carregando sessão local...');
    const { state, saveCreds } = await (0, baileys_1.useMultiFileAuthState)(SESSION_DIRECTORY);
    // Pareamento interrompido deixa `me` salvo sem `registered`, o que faz o
    // Baileys tentar login (e levar 401). Limpa pra refazer o vínculo.
    if (state.creds.me && !state.creds.registered) {
        console.log('🧹 Pareamento anterior incompleto, limpando sessão...');
        delete state.creds.me;
        delete state.creds.pairingCode;
        await saveCreds();
    }
    // Sessão nova: deixa o app pedir o número no terminal
    let pairingNumber = null;
    if (!state.creds.registered && requestPhoneNumber) {
        pairingNumber = await requestPhoneNumber();
    }
    console.log('🌐 Buscando versão mais recente do WhatsApp Web...');
    const { version } = await (0, baileys_1.fetchLatestWaWebVersion)();
    console.log(`📡 Usando versão WA Web: ${version.join('.')}`);
    const socket = (0, baileys_1.default)({
        version,
        auth: state,
        logger: (0, pino_1.default)({ level: 'silent' }),
        browser: baileys_1.Browsers.ubuntu('Chrome'),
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
        }
        else if (qr && pairingNumber && !pairingCodeRequested) {
            pairingCodeRequested = true;
            try {
                const pairingCode = await socket.requestPairingCode(pairingNumber);
                events.pairingCode?.(pairingCode);
            }
            catch (error) {
                pairingCodeRequested = false;
                console.error('⚠️ Erro ao gerar código de pareamento:', error.message);
            }
        }
        if (connection === 'connecting') {
            events.connecting?.();
        }
        else if (connection === 'close') {
            const statusCode = lastDisconnect?.error
                ?.output?.statusCode;
            const reason = lastDisconnect?.error?.message || 'Desconhecido';
            const ended = statusCode === baileys_1.DisconnectReason.loggedOut || statusCode === 403;
            events.disconnected?.({
                reason: `Código: ${statusCode} | Motivo: ${reason}`,
                code: statusCode,
                ended
            });
        }
        else if (connection === 'open') {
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
    const emitContacts = (contactList) => events.contacts?.(normalizeContacts(contactList));
    socket.ev.on('contacts.upsert', emitContacts);
    socket.ev.on('contacts.update', emitContacts);
    // Mensagens recebidas
    socket.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify' && type !== 'append')
            return;
        const normalizedMessages = [];
        for (const incomingMessage of messages) {
            const jid = incomingMessage.key.remoteJid;
            if (!incomingMessage.message || !jid || BLOCKED_JIDS.includes(jid))
                continue;
            normalizedMessages.push(await normalizeMessage(incomingMessage, type));
        }
        if (normalizedMessages.length) {
            if (type === 'notify') {
                await events.messages?.(normalizedMessages);
            }
            else if (type === 'append') {
                await events.backlog?.(normalizedMessages);
            }
        }
    });
    return socket;
}
/** Envia uma mensagem de texto. `quoting` é uma mensagem normalizada. */
async function sendMessage(connection, jid, text, { quoting } = {}) {
    const socket = connection;
    const options = quoting ? { quoted: quoting.raw } : {};
    return socket.sendMessage(jid, { text }, options);
}
/** Marca como lidas as mensagens normalizadas recebidas. */
async function markAsRead(connection, messages) {
    const socket = connection;
    const keys = messages
        .map(message => message.raw.key)
        .filter((key) => !!key);
    if (keys.length)
        await socket.readMessages(keys);
}
/** Informa ao WhatsApp que o bot está digitando no chat. */
async function startTyping(connection, jid) {
    await connection.sendPresenceUpdate('composing', jid);
}
/** Encerra o indicador de digitação no chat. */
async function stopTyping(connection, jid) {
    await connection.sendPresenceUpdate('paused', jid);
}
/** Espera `ms` milissegundos. */
function wait(ms) {
    return (0, baileys_1.delay)(ms);
}
/** Encerra a conexão de forma limpa. */
async function disconnect(connection) {
    try {
        connection?.end?.(undefined);
    }
    catch (error) {
        console.error('⚠️ Erro ao encerrar conexão:', error.message);
    }
}
