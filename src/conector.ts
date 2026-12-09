// 🔀 ÚNICO PONTO DE TROCA DA BIBLIOTECA
// Altere USE_BAILEYS em config.ts para alternar entre os dois adapters.
//
//   true  -> './baileys'        Baileys (leve, sem navegador, ideal p/ Termux)
//   false -> './whatsapp-web'   whatsapp-web.js (Puppeteer/Chromium)
//
// Todos os outros arquivos do projeto importam APENAS este arquivo.

import { USE_BAILEYS } from './config';
import type { Connector } from './types';

// require() em vez de import: só o adapter escolhido é carregado em runtime.
// O tipo garante que AMBOS implementam o mesmo contrato (Connector).
export const api: Connector = USE_BAILEYS
    ? (require('./baileys') as typeof import('./baileys'))
    : (require('./whatsapp-web') as typeof import('./whatsapp-web'));
