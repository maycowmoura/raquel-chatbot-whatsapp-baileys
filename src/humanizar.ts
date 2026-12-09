import { api } from './conector';
import type { MessageQueue } from './fila';

function randomBetween(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Processa a fila acumulada de um remetente: pede a resposta à IA, marca as
// mensagens como lidas e envia a resposta.
export async function processMessages({ jid, connection, contact, messages, texts }: MessageQueue): Promise<void> {
    if (texts.length === 0) {
        console.log(`Mensagens ignoradas de ${jid} (sem texto)`);
        return;
    }

    const messageText = texts.join('\n');
    console.log(`📩 Fila de ${contact}: ${messages.length} mensagem(ns) | Conteúdo: ${messageText}`);
    console.log('Carregando resposta da IA...');
    // return;

    const response = await fetch(`https://raquel-chatbot.maycowmoura.workers.dev/?phone=${encodeURIComponent(contact)}&message=${encodeURIComponent(messageText)}`);
    const responseData = await response.json();
    const replyText = responseData.reply;

    if (responseData.success && !replyText) {
        console.log(responseData.response);
        return;
    }

    if (!responseData.success) {
        console.log(`Erro ao obter resposta da IA: ${responseData.response}`);
        return;
    }

    console.log(`Resposta da IA: ${replyText.replace('\n\n', '\n>')}`);

    await api.markAsRead(connection, messages); // Marca todas como lidas
    await api.wait(randomBetween(500, 2000));
    await api.startTyping(connection, jid);

    const typingDuration = Math.min(Math.max(replyText.length * 50, 1500), 5000);
    await api.wait(typingDuration);

    await api.stopTyping(connection, jid);
    await api.sendMessage(connection, jid, replyText/*, { quoting: messages[0] }*/);
}
