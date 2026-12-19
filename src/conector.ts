// 🔁 PONTO DE TROCA DA BIBLIOTECA / MODO
// - USE_BAILEYS (config.ts): alterna Baileys <-> whatsapp-web.js.
// - --gateway / USE_GATEWAY=1: fala com o gateway (processo estável) em vez de
//   conectar direto no WhatsApp. Permite hot-reload do bot sem desconectar.
//
//   true  -> './baileys'        Baileys (leve, sem navegador, ideal p/ Termux)
//   false -> './whatsapp-web'   whatsapp-web.js (Puppeteer/Chromium)
//
// Todos os outros arquivos do projeto importam APENAS este arquivo.

import { USE_BAILEYS } from './config';
import type { Connector } from './types';

const useGateway = process.argv.includes('--gateway') || process.env.USE_GATEWAY === '1';

// require() em vez de import: só o adapter escolhido é carregado em runtime.
// O tipo garante que TODOS implementam o mesmo contrato (Connector).
export const api: Connector = useGateway
    ? (require('./gateway-client') as Connector)
    : (USE_BAILEYS
        ? (require('./baileys') as typeof import('./baileys'))
        : (require('./whatsapp-web') as typeof import('./whatsapp-web')));
