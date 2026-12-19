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

import http, { Server } from 'http';
import { setStorage, type StoredPayload } from './storage';

let server: Server;

export function startWebhook(): Server {
    if(server?.listening) {
        server.close();
    }

    const port = Number(process.env.WEBHOOK_PORT || 3000);

    server = http.createServer((req, res) => {
        const { pathname } = new URL(req.url || '', 'http://localhost');

        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

        if (pathname === '/') {
            res.writeHead(200);
            return res.end('Webhook rodando');
        }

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
            try {
                const body = JSON.parse(raw);
                setStorage(body);
                console.log('📩 Webhook recebido:', raw.slice(0, 50));

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end('{"ok":true}');
            } catch {
                console.log('Body não é um json:', raw)
            }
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
