"use strict";
// Extrai contato e texto de uma mensagem já normalizada por um adapter.
// O formato é o mesmo para baileys.ts e whatsapp-web.ts; ver API_WHATSAPP.md.
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseMessage = parseMessage;
const agenda_1 = require("./agenda");
function parseMessage(message) {
    const contact = (0, agenda_1.getContactName)(message.sender) || message.sender.split('@')[0] || message.jid.split('@')[0];
    console.log(`👤 : ${contact}`);
    let finalMessage = '';
    switch (message.type) {
        case 'texto':
            finalMessage = message.text;
            break;
        case 'audio':
            finalMessage = '[Usuário enviou um áudio]';
            break;
        case 'imagem':
            finalMessage = message.caption
                ? `[Usuário enviou uma imagem com legenda: ${message.caption}]`
                : '[Usuário enviou uma imagem]';
            break;
        case 'video':
            finalMessage = message.caption
                ? `[Usuário enviou um vídeo com legenda: ${message.caption}]`
                : '[Usuário enviou um vídeo]';
            break;
        case 'documento':
            finalMessage = `[Usuário enviou um documento: ${message.caption || 'arquivo'}]`;
            break;
        case 'figurinha':
            finalMessage = '[Usuário enviou uma figurinha]';
            break;
        default:
            finalMessage = message.text || '[Usuário enviou algo que não consigo ler]';
            break;
    }
    console.log('Mensagem recebida:', finalMessage);
    return { contact, text: finalMessage };
}
