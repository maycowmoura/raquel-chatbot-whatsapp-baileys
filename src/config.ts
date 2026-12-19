// Configuração geral do bot.

import { argv } from "process";

/** true = adapter Baileys; false = adapter whatsapp-web.js. */
const defaultUseBaileys = argv.includes('--baileys');
let useBaileys = defaultUseBaileys;

export function getUseBaileys(): boolean {
    return useBaileys;
}

export function setUseBaileys(value: boolean): void {
    useBaileys = value;
}

// Compatibilidade com imports existentes.
export const USE_BAILEYS = defaultUseBaileys;
export const MAX_RECONNECTIONS_PER_PERIOD = 10;
export const RESET_RECONNECTIONS_AFTER = 120 * 60 * 1000;
export const QUEUE_WAIT_MS = 13000;
export const IGNORE_MSG_OLDER_THAN_MS = 30 * 60 * 1000; // 30m
export const IGNORED_CONTACTS_FLAGS = ['**', '[i]'];
export const MEDIA_SIZE_LIMIT = 3e+6; // 3MB
export const SEND_MEDIA_TO_AI = true;
