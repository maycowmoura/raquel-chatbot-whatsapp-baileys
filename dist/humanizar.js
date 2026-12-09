"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processMessages = processMessages;
const conector_1 = require("./conector");
function randomBetween(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}
// Processa a fila acumulada de um remetente: pede a resposta à IA, marca as
// mensagens como lidas e envia a resposta.
async function processMessages({ jid, connection, contact, messages, texts }) {
    if (texts.length === 0) {
        console.log(`Mensagens ignoradas de ${jid} (sem texto)`);
        return;
    }
    const messageText = texts.join('\n');
    console.log(`📩 Fila de ${contact}: ${messages.length} mensagem(ns) | Conteúdo: ${messageText}`);
    console.log('Carregando resposta da IA...');
    return;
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
    await conector_1.api.markAsRead(connection, messages); // Marca todas como lidas
    await conector_1.api.wait(randomBetween(500, 2000));
    await conector_1.api.startTyping(connection, jid);
    const typingDuration = Math.min(Math.max(replyText.length * 50, 1500), 5000);
    await conector_1.api.wait(typingDuration);
    await conector_1.api.stopTyping(connection, jid);
    await conector_1.api.sendMessage(connection, jid, replyText /*, { quoting: messages[0] }*/);
}
