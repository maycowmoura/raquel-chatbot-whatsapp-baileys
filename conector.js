// 🔀 ÚNICO PONTO DE TROCA DA BIBLIOTECA
// Troque a linha abaixo para alternar entre os dois adapters.
//
//   './baileys.js'      -> Baileys (leve, sem navegador, ideal p/ Termux)
//   './whatsapp-web.js' -> whatsapp-web.js (Puppeteer/Chromium)
//
// Todos os outros arquivos do projeto importam APENAS este arquivo.
// module.exports = require('./baileys.js');
module.exports = require('./whatsapp-web.js');
