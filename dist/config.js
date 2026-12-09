"use strict";
// Configuração geral do bot.
Object.defineProperty(exports, "__esModule", { value: true });
exports.MEDIA_SIZE_LIMIT = exports.IGNORED_CONTACTS_FLAGS = exports.IGNORE_MSG_OLDER_THAN_MS = exports.QUEUE_WAIT_MS = exports.MAX_RECONNECTIONS_PER_HOUR = exports.USE_BAILEYS = void 0;
/** true = adapter Baileys; false = adapter whatsapp-web.js. */
exports.USE_BAILEYS = false;
exports.MAX_RECONNECTIONS_PER_HOUR = 5;
exports.QUEUE_WAIT_MS = 10000; // 10s
exports.IGNORE_MSG_OLDER_THAN_MS = 30 * 60 * 1000; // 30m
exports.IGNORED_CONTACTS_FLAGS = ['**', '[i]'];
exports.MEDIA_SIZE_LIMIT = 1e+7; // 10MB
