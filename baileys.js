// =============================================================================
// baileys.js — Adapter do Baileys para a API padronizada de WhatsApp
// =============================================================================
// Este arquivo é UM DOS DOIS adapters (o outro é whatsappjs.js).
// Ele esconde TODA a API do Baileys atrás do contrato documentado em
// API_WHATSAPP.md. Para trocar de biblioteca basta alterar conector.js.
// =============================================================================

const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestWaWebVersion,
    Browsers,
    getContentType,
    delay,
    downloadMediaMessage
} = require('baileys');
const pino = require('pino');

const BLOCKED_JIDS = ['status@broadcast', '0@c.us'];
const SESSION_DIRECTORY = 'baileys/auth_info';

// -----------------------------------------------------------------------------
// Normalização de mensagens -> formato comum do projeto
// -----------------------------------------------------------------------------
// { id, key, jid, sender, fromMe, name, text, caption, type, raw }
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

async function normalizeMessage(rawMessage, upcomingType) {
    const content = rawMessage.message || {};
    const rawType = getContentType(content);

    let type = 'outro';
    if (TEXT_TYPES.includes(rawType)) type = 'texto';
    else if (MEDIA_TYPES[rawType]) type = MEDIA_TYPES[rawType];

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
        mimetype = content.imageMessage?.mimetype;
        mediaSize = content.imageMessage?.fileLength;
    } else if (type === 'video') {
        caption = content.videoMessage?.caption || null;
        mimetype = content.videoMessage?.mimetype;
        mediaSize = content.videoMessage?.fileLength;
    } else if (type === 'documento') {
        const document = content.documentMessage
        || content.documentWithCaptionMessage?.message?.documentMessage;
        caption = document?.fileName || null;
        mimetype = content.documentMessage?.mimetype;
        mediaSize = content.documentMessage?.fileLength;
    }


    let media = null;
    if (['audio', 'imagem', 'documento'].includes(type)) {
        const buffer = await downloadMediaMessage(rawMessage, 'buffer');
        const base64 = buffer.toString('base64');
        media = `data:${mimetype};base64,${base64}`;
    }


    const rawTimestamp = rawMessage.messageTimestamp;
    const timestampSeconds = typeof rawTimestamp?.toNumber === 'function'
        ? rawTimestamp.toNumber()
        : Number(rawTimestamp || 0);

    return {
        id: rawMessage.key.id,
        key: rawMessage.key,
        jid: rawMessage.key.remoteJid,
        sender: rawMessage.key.remoteJidAlt || rawMessage.key.participant || rawMessage.key.remoteJid,
        fromMe: !!rawMessage.key.fromMe,
        name: rawMessage.pushName || 'Contato',
        text,
        caption,
        type,
        media,
        mediaSize,
        isRealtime: upcomingType == 'notify',
        timestamp: timestampSeconds * 1000,
        raw: rawMessage
    };
}

function normalizeContacts(items) {
    return (items || []).map(contact => ({
        jid: contact.id,
        name: contact.name || contact.notify || ''
    }));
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
    console.log('🔄 Baileys: Carregando sessão local...');
    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIRECTORY);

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
    if (!state.creds.registered && typeof requestPhoneNumber === 'function') {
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
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            const reason = lastDisconnect?.error?.message || 'Desconhecido';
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
            events.history({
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
        if (type !== 'notify' && type !== 'append') return;

        const normalizedMessages = [];
        for (const incomingMessage of messages) {
            if (!incomingMessage.message || BLOCKED_JIDS.includes(incomingMessage.key.remoteJid)) continue;
            normalizedMessages.push(await normalizeMessage(incomingMessage, type));
        }
        if (normalizedMessages.length) {
            if (type == 'notify') {
                await events.messages?.(normalizedMessages);
            } else if (type == 'append') {
                await events.backlog?.(normalizedMessages);
            }
        }
    });

    return socket;
}

/** Envia uma mensagem de texto. `quoting` é uma mensagem normalizada. */
async function sendMessage(connection, jid, text, { quoting } = {}) {
    const options = quoting ? { quoted: quoting.raw || quoting } : {};
    return connection.sendMessage(jid, { text }, options);
}

/** Marca como lidas as mensagens normalizadas recebidas. */
async function markAsRead(connection, messages) {
    const keys = (messages || []).map(message => message.key).filter(Boolean);
    if (keys.length) await connection.readMessages(keys);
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
    return delay(ms);
}

/** Encerra a conexão de forma limpa. */
async function disconnect(connection) {
    try {
        connection?.end?.(undefined);
    } catch (error) {
        console.error('⚠️ Erro ao encerrar conexão:', error.message);
    }
}

module.exports = { connect, sendMessage, markAsRead, startTyping, stopTyping, wait, disconnect };
