// Message queue: groups messages by sender and processes them after
// 10 seconds without a new message from that sender.
const { parseMessage } = require('./comandos.js');
const { processMessages } = require('./humanizar.js');
const { QUEUE_WAIT_MS, IGNORE_MSG_OLDER_THAN_MS } = require('./config.js');
const { shouldIgnoreContact } = require('./agenda.js');


// Kept on global so it survives module hot reloads from index.js.
global.MESSAGE_QUEUES = global.MESSAGE_QUEUES || {};

// Adds a message to the chat queue and resets its 10 second timer.
function enqueue(connection, message, contact, text) {
    const jid = message.jid;
    const queue = global.MESSAGE_QUEUES[jid] = global.MESSAGE_QUEUES[jid] || { jid, connection, contact, messages: [], texts: [] };

    queue.connection = connection;
    queue.contact = contact;
    queue.messages.push(message);
    if (text && text.trim()) queue.texts.push(text.trim());

    clearTimeout(queue.timer);
    queue.timer = setTimeout(() => processQueue(jid), QUEUE_WAIT_MS);
}

// Passes the full chat queue to the response handler.
async function processQueue(jid) {
    const queue = global.MESSAGE_QUEUES[jid];
    if (!queue) return;

    delete global.MESSAGE_QUEUES[jid];
    delete queue.timer;

    if (shouldIgnoreContact(queue.messages[0])) {
        console.log(`Contato ignorado: ${jid}`);
        return;
    }

    // ignora mensagens com mais de X minutos de idade
    if (queue.messages.find(msg => Date.now() - msg.timestamp > IGNORE_MSG_OLDER_THAN_MS)) {
        console.log(`Mensagens ignoradas de ${jid} (mais de 30 minutos de idade)`);
        return;
    }

    await processMessages(queue);
}

module.exports = { enqueue };
