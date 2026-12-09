"use strict";
// Fila de mensagens: agrupa por remetente e processa depois de 10 segundos
// sem nenhuma mensagem nova daquele remetente.
Object.defineProperty(exports, "__esModule", { value: true });
exports.enqueue = enqueue;
const agenda_1 = require("./agenda");
const config_1 = require("./config");
const humanizar_1 = require("./humanizar");
// Uma fila por chat. Sobrevive entre mensagens porque não é recarregado.
const queues = {};
/** Adiciona uma mensagem na fila do chat e reinicia o timer de 10s dele. */
function enqueue(connection, message, contact, text) {
    const jid = message.jid;
    const queue = queues[jid] = queues[jid] || { jid, connection, contact, messages: [], texts: [] };
    queue.connection = connection;
    queue.contact = contact;
    queue.messages.push(message);
    if (text && text.trim())
        queue.texts.push(text.trim());
    clearTimeout(queue.timer);
    queue.timer = setTimeout(() => processQueue(jid), config_1.QUEUE_WAIT_MS);
}
/** Passa a fila completa do chat para o handler de resposta. */
async function processQueue(jid) {
    const queue = queues[jid];
    if (!queue)
        return;
    delete queues[jid];
    if ((0, agenda_1.shouldIgnoreContact)(queue.messages[0].jid)) {
        console.log(`Contato ignorado: ${jid}`);
        return;
    }
    // ignora mensagens com mais de X minutos de idade
    if (queue.messages.find(msg => Date.now() - msg.timestamp > config_1.IGNORE_MSG_OLDER_THAN_MS)) {
        console.log(`Mensagens ignoradas de ${jid} (mais de 30 minutos de idade)`);
        return;
    }
    await (0, humanizar_1.processMessages)(queue);
}
