// Extrai contato e texto de uma mensagem já normalizada por um adapter.
// O formato é o mesmo para baileys.ts e whatsapp-web.ts; ver API_WHATSAPP.md.

import { getContactName } from './agenda';
import { MEDIA_SIZE_LIMIT, SEND_MEDIA_TO_AI } from './config';
import type { ApiMessages, NormalizedMessage } from './types';

export function parseMessage(message: NormalizedMessage): { contact: string; apiMessage: ApiMessages } {
    const contact = getContactName(message) || message.sender.split('@')[0] || message.jid.split('@')[0];
    console.log(`👤 : ${contact}`);

    const result = SEND_MEDIA_TO_AI
        ? parseWithMedia(message)
        : parseTextOnly(message);

    console.log('Mensagem recebida:', result.map(m => {
        if(m.type == 'media') m.media = m.media.split(';')[0];
        return m;
    }));

    return { contact, apiMessage: result };
}




function parseWithMedia(message: NormalizedMessage): ApiMessages {
    const result: ApiMessages = [];
    const allowedMediaSize = (mediaSize: typeof message.mediaSize) => mediaSize && mediaSize <= MEDIA_SIZE_LIMIT;

    if (message.type == 'texto') {
        result.push({ type: 'text', text: message.text });

    } else if (['audio', 'imagem', 'documento'].includes(message.type)) {
        if (!allowedMediaSize(message.mediaSize)) {
            let text = `[Usuário enviou ${message.type}] grande demais para ser lido.`
            if(message.caption) text += ` Legenda: "${message.caption}"`;
            result.push({ type: 'text', text })
        } else if (message.media) {
            result.push({ type: 'media', media: message.media })
            if (message.caption) result.push({ type: 'text', text: message.caption })
        }

    } else if (message.type == 'video') {
        const text = message.caption
            ? `[Usuário enviou um vídeo com legenda: "${message.caption}"]`
            : '[Usuário enviou um vídeo]';
        result.push({ type: 'text', text });

    } else if (message.type == 'figurinha') {
        result.push({ type: 'text', text: '[Usuário enviou uma figurinha]' });

    } else {
        result.push({ type: 'text', text: '[Usuário enviou algo que não consigo ler]' });
        console.log('Tipo de msg não suportado:', message.type);
    }

    return result;
}



function parseTextOnly(message: NormalizedMessage): ApiMessages {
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
            console.log('Tipo de msg não suportado:', message.type);
            break;
    }

    return [{ type: 'text', text: finalMessage }];
}