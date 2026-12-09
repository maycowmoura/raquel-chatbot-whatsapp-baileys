"use strict";
// 🔀 ÚNICO PONTO DE TROCA DA BIBLIOTECA
// Altere USE_BAILEYS em config.ts para alternar entre os dois adapters.
//
//   true  -> './baileys'        Baileys (leve, sem navegador, ideal p/ Termux)
//   false -> './whatsapp-web'   whatsapp-web.js (Puppeteer/Chromium)
//
// Todos os outros arquivos do projeto importam APENAS este arquivo.
Object.defineProperty(exports, "__esModule", { value: true });
exports.api = void 0;
const config_1 = require("./config");
// require() em vez de import: só o adapter escolhido é carregado em runtime.
// O tipo garante que AMBOS implementam o mesmo contrato (Connector).
exports.api = config_1.USE_BAILEYS
    ? require('./baileys')
    : require('./whatsapp-web');
