// =============================================================================
// storage.ts — estado recebido pelo webhook, lido por todo o projeto
// =============================================================================
// O webhook grava aqui o último POST; agenda.ts lê para saber quais contatos
// estão ignorados. Arquivo: global_storage.json (na raiz do projeto).
// =============================================================================

import fs from 'fs';
import path from 'path';
import { PROJECT_ROOT } from './paths';

const STORAGE_FILE = path.join(PROJECT_ROOT, 'global_storage.json');

/** Contatos ignorados temporariamente pelo webhook. */
export interface IgnoredChat {
    chatId: string;
    ignoreUntil: number;
}

export interface StoredPayload {
    ignored_chats?: IgnoredChat[];
    disable_assistent?: boolean;
    [key: string]: unknown;
}

function load(): StoredPayload {
    try {
        return JSON.parse(fs.readFileSync(STORAGE_FILE, 'utf-8'));
    } catch {
        return {};
    }
}

let storage: StoredPayload = load();

export function getStorage(): StoredPayload {
    return storage;
}

/** Grava o payload em memória e salva em global_storage.json. */
export function setStorage(payload: StoredPayload): void {
    storage = payload;
    try {
        fs.writeFileSync(STORAGE_FILE, JSON.stringify(payload, null, 2), 'utf-8');
    } catch (error) {
        console.error('⚠️ Erro ao salvar global_storage.json:', error.message);
    }
}
