// Tipos específicos do adapter Baileys (baileys.ts)

import type makeWASocket from 'baileys' with { 'resolution-mode': 'import' };

/** Conexão devolvida por `connect()` no adapter do Baileys. */
export type BaileysSocket = ReturnType<typeof makeWASocket>;

/** Valor de tamanho de mídia do protobuf: number ou Long. */
export type ProtobufSize = number | { toNumber(): number } | null | undefined;
