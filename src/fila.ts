// Fila de mensagens: agrupa por remetente e processa depois de 10 segundos
// sem nenhuma mensagem nova daquele remetente.

import { shouldIgnoreContact } from './agenda';
import { QUEUE_WAIT_MS, IGNORE_MSG_OLDER_THAN_MS } from './config';
import { processMessages } from './humanizar';
import type { ApiMessages, NormalizedMessage } from './types';

export interface MessageQueue {
    jid: string;
    connection: unknown;
    contact: string;
    messages: NormalizedMessage[];
    apiMessages: ApiMessages;
    timer?: NodeJS.Timeout;
}

// Uma fila por chat. Sobrevive entre mensagens porque não é recarregado.
const queues: Record<string, MessageQueue> = {};

/** Adiciona uma mensagem na fila do chat e reinicia o timer de 10s dele. */
export function enqueue(connection: unknown, message: NormalizedMessage, contact: string, apiMessage: ApiMessages): void {
    const jid = message.jid;
    const queue = queues[jid] = queues[jid] || { jid, connection, contact, messages: [], apiMessages: [] };

    queue.connection = connection;
    queue.contact = contact;
    queue.messages.push(message);
    queue.apiMessages.push(...apiMessage)

    console.log(`[queue] Mensagem adicionada; tamanho=${queue.messages.length}`);

    clearTimeout(queue.timer);
    queue.timer = setTimeout(() => processQueue(jid), QUEUE_WAIT_MS);
}

/** Passa a fila completa do chat para o handler de resposta. */
async function processQueue(jid: string): Promise<void> {
    const queue = queues[jid];
    if (!queue) return;

    delete queues[jid];

    if (shouldIgnoreContact(queue.messages[0].jid)) {
        console.log(`[queue] Contato ignorado: ${jid}`);
        return;
    }

    // ignora mensagens com mais de X minutos de idade
    if (queue.messages.find(msg => Date.now() - msg.timestamp > IGNORE_MSG_OLDER_THAN_MS)) {
        console.log(`[queue] Mensagens antigas de ${jid} descartadas.`);
        return;
    }

    console.log(`[queue] Processando lote; mensagens=${queue.messages.length}`);
    try {
        await processMessages(queue);
    } catch (error) {
        console.error('[queue] Falha ao processar lote:', error);
    }
}
