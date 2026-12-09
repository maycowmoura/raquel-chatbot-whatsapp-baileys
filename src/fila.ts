// Fila de mensagens: agrupa por remetente e processa depois de 10 segundos
// sem nenhuma mensagem nova daquele remetente.

import { shouldIgnoreContact } from './agenda';
import { QUEUE_WAIT_MS, IGNORE_MSG_OLDER_THAN_MS } from './config';
import { processMessages } from './humanizar';
import type { NormalizedMessage } from './types';

export interface MessageQueue {
    jid: string;
    connection: unknown;
    contact: string;
    messages: NormalizedMessage[];
    texts: string[];
    timer?: NodeJS.Timeout;
}

// Uma fila por chat. Sobrevive entre mensagens porque não é recarregado.
const queues: Record<string, MessageQueue> = {};

/** Adiciona uma mensagem na fila do chat e reinicia o timer de 10s dele. */
export function enqueue(connection: unknown, message: NormalizedMessage, contact: string, text: string): void {
    const jid = message.jid;
    const queue = queues[jid] = queues[jid] || { jid, connection, contact, messages: [], texts: [] };

    queue.connection = connection;
    queue.contact = contact;
    queue.messages.push(message);
    if (text && text.trim()) queue.texts.push(text.trim());

    clearTimeout(queue.timer);
    queue.timer = setTimeout(() => processQueue(jid), QUEUE_WAIT_MS);
}

/** Passa a fila completa do chat para o handler de resposta. */
async function processQueue(jid: string): Promise<void> {
    const queue = queues[jid];
    if (!queue) return;

    delete queues[jid];

    if (shouldIgnoreContact(queue.messages[0].jid)) {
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
