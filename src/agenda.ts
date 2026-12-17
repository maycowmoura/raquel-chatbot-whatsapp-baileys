// =============================================================================
// agenda.ts — mapa de contatos (jid -> nome salvo), em agenda-*.json
// =============================================================================

import fs from 'fs';
import path from 'path';
import { IGNORED_CONTACTS_FLAGS, USE_BAILEYS } from './config';
import { PROJECT_ROOT } from './paths';
import { getStorage } from './storage';
import type { Contact, HistoryPayload, NormalizedMessage } from './types';

const AGENDA_FILE = path.join(PROJECT_ROOT, USE_BAILEYS ? 'agenda-baileys.json' : 'agenda-whatsappwebjs.json');

export const contactAgenda: Record<string, string> = loadAgenda();

function loadAgenda(): Record<string, string> {
    if (!fs.existsSync(AGENDA_FILE)) return {};
    try {
        const agenda = JSON.parse(fs.readFileSync(AGENDA_FILE, 'utf-8'));
        console.log(`📂 Agenda carregada (${Object.keys(agenda).length} contatos).`);
        return agenda;
    } catch (error) {
        console.error('⚠️ Erro ao ler agenda:', error.message);
        return {};
    }
}

function saveAgenda(): void {
    try {
        fs.writeFileSync(AGENDA_FILE, JSON.stringify(contactAgenda, null, 2), 'utf-8');
    } catch (error) {
        console.error('⚠️ Erro ao salvar agenda:', error.message);
    }
}

/** Recebe contatos normalizados pelos adapters: [{ jid, name }]. Retorna true se algo mudou. */
export function updateContactList(items: Contact[] | undefined): boolean {
    if (!items || items.length === 0) return false;

    let changed = false;
    for (const entry of items) {
        if (entry.name && contactAgenda[entry.jid] !== entry.name) {
            contactAgenda[entry.jid] = entry.name;
            changed = true;
        }
    }

    if (changed) saveAgenda();
    return changed;
}

/** Recebe o histórico normalizado de um adapter. */
export function processHistory({ contacts, chats, progress, complete }: HistoryPayload): void {
    const percentage = progress !== null && progress !== undefined ? `${progress}%` : 'em andamento...';
    console.log(`📊 Sincronizando histórico: ${percentage} | Contatos: ${contacts?.length || 0} | Chats: ${chats || 0}`);

    updateContactList(contacts);

    if (complete) {
        console.log(`🎉 Sincronização concluída (100%)! Total na agenda: ${Object.keys(contactAgenda).length} contatos.`);
    }
}

/** Procura o nome do contato. Aceita a mensagem normalizada (testa sender e jid)
 *  ou um jid avulso. Tenta os sufixos de JID conhecidos. */
export function getContactName(message: NormalizedMessage | string): string {
    const candidates = typeof message === 'string' ? [message] : [message.sender, message.jid];

    for (const candidate of candidates) {
        for (const suffix of ['', '@c.us', '@s.whatsapp.net', '@lid']) {
            const name = contactAgenda[candidate + suffix];
            if (name) return name;
        }
    }
    return '';
}

/** true se o contato está na lista de ignorados (pelo nome ou pelo webhook). */
export function shouldIgnoreContact(jid: string): boolean {
    const name = getContactName(jid);
    if (IGNORED_CONTACTS_FLAGS.some(flag => name.includes(flag))) return true;

    const storage = getStorage();
    if (typeof storage === 'string') return false;

    return storage.ignored_chats?.some(item =>
        item.chatId.replace(/\D/g, '') === name && item.ignoreUntil >= Date.now()
    ) ?? false;
}
