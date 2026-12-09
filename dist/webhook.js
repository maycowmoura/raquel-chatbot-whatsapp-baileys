"use strict";
// =============================================================================
// webhook.ts — Recebe POST e guarda o corpo no storage (global_storage.json)
// =============================================================================
// Sobe junto com o index.ts, independente da conexão do WhatsApp.
// Outros arquivos leem o payload com getStorage() (ver storage.ts).
//
// Variáveis de ambiente (opcionais):
//   WEBHOOK_PORT  -> porta (padrão 3000). Se já houver algo na porta, use outra.
//   WEBHOOK_TOKEN -> a checagem do token está DESATIVADA (como no JS original).
// =============================================================================
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startWebhook = startWebhook;
const http_1 = __importDefault(require("http"));
const storage_1 = require("./storage");
function startWebhook() {
    const port = Number(process.env.WEBHOOK_PORT || 3000);
    const server = http_1.default.createServer((req, res) => {
        const { pathname } = new URL(req.url || '', 'http://localhost');
        if (pathname !== '/webhook') {
            res.writeHead(404);
            return res.end();
        }
        if (req.method !== 'POST') {
            res.writeHead(405);
            return res.end();
        }
        let raw = '';
        req.on('data', chunk => { raw += chunk; });
        req.on('end', () => {
            // corpo que não é JSON fica guardado como string bruta
            let body = raw;
            try {
                body = JSON.parse(raw);
            }
            catch { /* não é JSON */ }
            (0, storage_1.setStorage)(body);
            console.log('📩 Webhook recebido:', body);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{"ok":true}');
        });
    });
    // Porta ocupada não pode derrubar o bot do WhatsApp
    server.on('error', (error) => {
        console.error(`⚠️ Webhook não subiu na porta ${port}: ${error.message}`);
    });
    server.listen(port, '0.0.0.0', () => {
        console.log(`🌐 Webhook ouvindo na porta ${port}`);
    });
    return server;
}
// Dois avisos que não são "firula" e vão te quebrar na VPS:
// - Abrir TCP 3000 na Security List da VCN e no firewall da instância (Ubuntu da Oracle bloqueia por iptables por padrão).
// - Rodar o bot uma vez fora do PM2 pra parear, porque sob PM2 não existe stdin.
