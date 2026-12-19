import { api } from './conector';
import type { MessageQueue } from './fila';
import { ApiRequestBody } from './types';

function randomBetween(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Processa a fila acumulada de um remetente: pede a resposta à IA, marca as
// mensagens como lidas e envia a resposta.
export async function processMessages({ jid, connection, contact, messages, apiMessages }: MessageQueue): Promise<void> {
    console.log(`[ai] Return para ignorar msgs; mensagens=${messages.length}`);
    return;

    const body: ApiRequestBody = {
        sender: contact,
        messages: apiMessages
    };

    const startedAt = Date.now();
    const response = await fetch(`https://raquel-chatbot.maycowmoura.workers.dev/?api=1`, {
        method: 'post',
        body: JSON.stringify(body)
    });
    console.log(`[ai] HTTP ${response.status}; duração=${Date.now() - startedAt}ms`);
    if (!response.ok) throw new Error(`API respondeu HTTP ${response.status}`);
    const responseData = await response.json();
    const replyText = responseData.reply;

    if (responseData.success && !replyText) {
        console.log('[ai] API retornou sem texto de resposta.', responseData.response);
        return;
    }

    if (!responseData.success) {
        console.error('[ai] API informou falha ao gerar resposta.');
        return;
    }

    console.log(`[ai] Resposta da IA: ${replyText.replace('\n\n', '\n>')}`);

    await api.markAsRead(connection, messages); // Marca todas como lidas
    await api.wait(randomBetween(500, 2000));
    await api.startTyping(connection, jid);

    const typingDuration = Math.min(Math.max(replyText.length * 50, 1500), 5000);
    await api.wait(typingDuration);

    await api.stopTyping(connection, jid);
    await api.sendMessage(connection, jid, replyText/*, { quoting: messages[0] }*/);
    console.log('[whatsapp] Resposta enviada com sucesso.');
}
