// Extracts a contact and text from a message already normalized by an adapter.
// The shape is shared by baileys.js and whatsapp-web.js; see API_WHATSAPP.md.
const { getContactName } = require('./agenda.js');

function parseMessage(message) {
    const contact = getContactName(message.sender) || message.sender?.split('@')[0] || message.jid?.split('@')[0] || message.jid;

    console.log(`👤 Número: ${message.sender.split('@')[0]} | Perfil: ${message.name} | Agenda: ${contact}`);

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

module.exports = { parseMessage };
