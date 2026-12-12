// Configuração geral do bot.

/** true = adapter Baileys; false = adapter whatsapp-web.js. */
export const USE_BAILEYS = false;
export const MAX_RECONNECTIONS_PER_PERIOD = 5;
export const RESET_RECONNECTIONS_AFTER = 120 * 60 * 1000;
export const QUEUE_WAIT_MS = 10000; // 10s
export const IGNORE_MSG_OLDER_THAN_MS = 30 * 60 * 1000; // 30m
export const IGNORED_CONTACTS_FLAGS = ['**', '[i]'];
export const MEDIA_SIZE_LIMIT = 3e+6; // 3MB
export const SEND_MEDIA_TO_AI = true;
