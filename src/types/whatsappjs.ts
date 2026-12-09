// Tipos específicos do adapter whatsapp-web.js (whatsapp-web.ts)

import type { Client } from 'whatsapp-web.js';

/** Conexão devolvida por `connect()` no adapter do whatsapp-web.js. */
export type WWebJsConnection = Client;

/** Mapa LID (@lid) -> número real (@c.us), salvo em lid-map.json. */
export type LidMap = Record<string, string>;
