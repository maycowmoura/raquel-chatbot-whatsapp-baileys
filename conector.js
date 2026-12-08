// 🔀 ÚNICO PONTO DE TROCA DA BIBLIOTECA
// Troque a linha abaixo para alternar entre os dois adapters.
//
//   './baileys.js'      -> Baileys (leve, sem navegador, ideal p/ Termux)
//   './whatsapp-web.js' -> whatsapp-web.js (Puppeteer/Chromium)
//
// Todos os outros arquivos do projeto importam APENAS este arquivo.


const { USE_BAILEYS } = require('./config.js');
module.exports = USE_BAILEYS ? require('./baileys.js') : require('./whatsapp-web.js');
