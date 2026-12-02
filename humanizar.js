const api = require('./conector.js');

function randomBetween(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Processes one sender's accumulated queue, requests an AI reply, marks the
// messages as read, and sends the reply.
async function processMessages({ jid, connection, contact, messages, texts }) {
    if (texts.length === 0) {
        console.log(`Mensagens ignoradas de ${jid} (sem texto)`);
        await api.markAsRead(connection, messages);
        return;
    }

    const messageText = texts.join('\n');
    console.log(`📩 Fila de ${jid}: ${messages.length} mensagem(ns) | Conteúdo: ${messageText}`);
    console.log('Carregando resposta da IA...');

    const response = await fetch(`https://raquel-chatbot.maycowmoura.workers.dev/?phone=${encodeURIComponent(contact)}&message=${encodeURIComponent(messageText)}`);
    const responseData = await response.json();
    const replyText = responseData.reply;

    if(responseData.success && !replyText){
        console.log(responseData.response);
        return;
    }

    if(!responseData.success){
        console.log(`Erro ao obter resposta da IA: ${responseData.response}`);
        return;
    }

    console.log(`Resposta da IA: ${replyText}`);

    await api.markAsRead(connection, messages); // Marca todas como lidas
    await api.wait(randomBetween(1000, 2000));
    await api.startTyping(connection, jid);

    const typingDuration = Math.min(Math.max(replyText.length * 50, 1500), 5000);
    await api.wait(typingDuration);

    await api.stopTyping(connection, jid);
    await api.sendMessage(connection, jid, replyText/*, { quoting: messages[0] }*/);

    await api.wait(randomBetween(3000, 6000));
}

module.exports = { processMessages };
