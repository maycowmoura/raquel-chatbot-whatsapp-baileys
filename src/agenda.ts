// =============================================================================
// agenda.ts — mapa de contatos (jid -> nome salvo), em agenda-*.json
// =============================================================================

import fs from 'fs';
import path from 'path';
import { IGNORED_CONTACTS_FLAGS, getUseBaileys } from './config';
import { BAILEYS_DIRECTORY, WWEBJS_DIRECTORY } from './paths';
import { getStorage } from './storage';
import type { Contact, HistoryPayload, NormalizedMessage } from './types';

let currentAgendaFile: string | null = null;
let contactAgenda: Record<string, string> = {};

function getAgendaFile(): string {
    const baseDirectory = getUseBaileys() ? BAILEYS_DIRECTORY : WWEBJS_DIRECTORY;
    return path.join(baseDirectory, 'agenda.json');
}

function ensureAgendaLoaded(): void {
    const agendaFile = getAgendaFile();
    if (currentAgendaFile === agendaFile) return;

    currentAgendaFile = agendaFile;
    contactAgenda = {};

    if (!fs.existsSync(agendaFile)) return;
    try {
        contactAgenda = JSON.parse(fs.readFileSync(agendaFile, 'utf-8'));
        console.log(`[agenda] Agenda carregada (${Object.keys(contactAgenda).length} contatos).`);
    } catch (error) {
        console.error('[agenda] Erro ao ler agenda:', (error as Error).message);
        contactAgenda = {};
    }
}

function saveAgenda(): void {
    ensureAgendaLoaded();
    const agendaFile = currentAgendaFile ?? getAgendaFile();
    try {
        fs.mkdirSync(path.dirname(agendaFile), { recursive: true });
        fs.writeFileSync(agendaFile, JSON.stringify(contactAgenda, null, 2), 'utf-8');
    } catch (error) {
        console.error('[agenda] Erro ao salvar agenda:', (error as Error).message);
    }
}

/** Recebe contatos normalizados pelos adapters: [{ jid, name }]. Retorna true se algo mudou. */
export function updateContactList(items: Contact[] | undefined): boolean {
    ensureAgendaLoaded();
    if (!items || items.length === 0) return false;

    let changed = false;
    for (const entry of items) {
        // Só persiste nome salvo na agenda do celular; entradas sem nome são ignoradas.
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
    ensureAgendaLoaded();
    const percentage = progress !== null && progress !== undefined ? `${progress}%` : 'em andamento...';
    console.log(`[agenda] Sincronizando histórico: ${percentage} | Contatos: ${contacts?.length || 0} | Chats: ${chats || 0}`);

    updateContactList(contacts);

    if (complete) {
        console.log(`[agenda] Sincronização concluída (100%)! Total na agenda: ${Object.keys(contactAgenda).length} contatos.`);
    }
}

function getContactCandidates(message: NormalizedMessage | string): string[] {
    if (typeof message === 'string') return [message];
    return [message.sender, message.jid];
}

function getContactLookupKeys(candidate: string): string[] {
    const keys = [candidate];
    const atIndex = candidate.indexOf('@');
    const base = atIndex >= 0 ? candidate.slice(0, atIndex) : candidate;

    for (const suffix of ['', '@c.us', '@s.whatsapp.net', '@lid']) {
        const key = base + suffix;
        if (!keys.includes(key)) keys.push(key);
    }

    return keys;
}

/** Retorna os nomes salvos na agenda do celular para o contato (nunca nome de perfil/pushName). */
export function getContactName(message: NormalizedMessage | string): string[] {
    ensureAgendaLoaded();
    const candidates = getContactCandidates(message);
    const names: string[] = [];

    for (const candidate of candidates) {
        if (!candidate) continue;
        for (const key of getContactLookupKeys(candidate)) {
            const name = contactAgenda[key];
            if (name && !names.includes(name)) names.push(name);
        }
    }

    return names;
}

/** true se o contato está na lista de ignorados (pelo nome ou pelo webhook). */
export function shouldIgnoreContact(jid: string): boolean {
    ensureAgendaLoaded();
    const names = getContactName(jid);

    if (names.some(name => IGNORED_CONTACTS_FLAGS.some(flag => name.includes(flag)))) {
        return true;
    }

    const storage = getStorage();
    if (typeof storage !== 'object' || storage === null) return false;

    const ignoredChats = storage.ignored_chats;
    if (!Array.isArray(ignoredChats)) return false;

    const candidateDigits = getContactCandidates(jid)
        .map(candidate => candidate.replace(/\D/g, ''))
        .filter(Boolean);

    return ignoredChats.some(item => {
        if (!item || item.ignoreUntil < Date.now()) return false;
        const ignoredDigits = String(item.chatId ?? '').replace(/\D/g, '');
        if (!ignoredDigits) return false;

        const nameMatches = names.some(name => name.replace(/\D/g, '') === ignoredDigits);
        const jidMatches = candidateDigits.some(digits => digits === ignoredDigits);
        return nameMatches || jidMatches;
    });
}

export function getContactAgendaSize(): number {
    ensureAgendaLoaded();
    return Object.keys(contactAgenda).length;
}
