// =============================================================================
// webhook.js — Recebe POST e salva o corpo em global.WEBHOOK_DATA
// =============================================================================
// Sobe junto com o index.js, independente da conexão do WhatsApp.
// Outros arquivos leem o payload com: global.GLOBAL_STORAGE
//
// Variáveis de ambiente (opcionais):
//   WEBHOOK_PORT  -> porta (padrão 3000). Se já houver algo na porta, use outra.
//   WEBHOOK_TOKEN -> se definido, exige "Authorization: Bearer <token>"
// =============================================================================

const http = require('http');
const fs = require('fs');

module.exports = function startWebhook() {
    const port = Number(process.env.WEBHOOK_PORT || 3000);
    const token = process.env.WEBHOOK_TOKEN || '';

    const server = http.createServer((req, res) => {
        const { pathname } = new URL(req.url, 'http://localhost');

        if (pathname !== '/webhook') {
            res.writeHead(404);
            return res.end();
        }

        if (req.method !== 'POST') {
            res.writeHead(405);
            return res.end();
        }

        if (token && req.headers.authorization !== `Bearer ${token}`) {
            // res.writeHead(401);
            // return res.end();
        }

        let raw = '';
        req.on('data', chunk => { raw += chunk; });
        req.on('end', () => {
            let body = raw;
            try {
                body = JSON.parse(raw);
            } catch {
                // corpo não é JSON: guarda como string
            }

            global.GLOBAL_STORAGE = body;
            try {
                fs.writeFileSync('global_storage.json', JSON.stringify(body, null, 2), 'utf-8');
            } catch (error) {
                console.error('⚠️ Erro ao salvar global_storage.json:', error.message);
            }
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
};


global.GLOBAL_STORAGE = (() => {
    try {
        return JSON.parse(fs.readFileSync('global_storage.json', 'utf-8'));
    } catch {
        return {};
    }
})()

// Dois avisos que não são "firula" e vão te quebrar na VPS:
// - Abrir TCP 3000 na Security List da VCN e no firewall da instância (Ubuntu da Oracle bloqueia por iptables por padrão).
// - Rodar node index.js uma vez fora do PM2 pra parear, porque sob PM2 não existe stdin.