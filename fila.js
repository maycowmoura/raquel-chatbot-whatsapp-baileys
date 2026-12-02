// Message queue: groups messages by sender and processes them after
// 10 seconds without a new message from that sender.
const { processMessages } = require('./humanizar.js');

const WAIT_MS = 10000; // 10s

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
    queue.timer = setTimeout(() => processQueue(jid), WAIT_MS);
}

// Passes the full chat queue to the response handler.
async function processQueue(jid) {
    const queue = global.MESSAGE_QUEUES[jid];
    if (!queue) return;

    // Remove before processing so incoming messages during the AI request
    // start a separate queue.
    delete global.MESSAGE_QUEUES[jid];
    delete queue.timer;

    await processMessages(queue);
}

module.exports = { enqueue };
