// ============================================================================
// gateway.ts — Processo ESTÁVEL que mantém a conexão do WhatsApp.
// ============================================================================
// Rode este processo uma vez e deixe rodando. Ele segura a sessão do WA.
// O bot (lógica) roda em processo separado com watch e fala com este gateway,
// então você pode alterar código do bot sem desconectar o WhatsApp.
//
// Uso: npx tsx src/gateway.ts [--baileys]
// ============================================================================

import http from 'http';
import readline from 'readline';
import { generate as generateQrCode } from 'qrcode-terminal';
import { MAX_RECONNECTIONS_PER_PERIOD, RESET_RECONNECTIONS_AFTER, USE_BAILEYS } from './config';
import type { Connector } from './types';

// Gateway sempre usa o adapter real (nunca o gateway-client).
const api: Connector = USE_BAILEYS
    ? (require('./baileys') as typeof import('./baileys'))
    : (require('./whatsapp-web') as typeof import('./whatsapp-web'));
import type { NormalizedMessage } from './types';

const PORT = Number(process.env.GATEWAY_PORT || 3111);

let currentConnection: unknown = null;
let lastRetry = Date.now();

// ---------------------------------------------------------------------------
// SSE clients (bot processes)
// ---------------------------------------------------------------------------
type SSEClient = { id: number; res: http.ServerResponse };
let nextClientId = 1;
const clients = new Set<SSEClient>();

function stringifyEventData(data: unknown): string {
    return JSON.stringify(data, (_key, value) => (typeof value === 'bigint' ? value.toString() : value));
}

function broadcast(event: string, data: unknown): void {
    let payload: string;
    try {
        payload = `event: ${event}\ndata: ${stringifyEventData(data)}\n\n`;
    } catch (error) {
        console.error('[gateway] falha ao serializar evento', event, (error as Error)?.message || error);
        return;
    }
    for (const client of clients) {
        try {
            client.res.write(payload);
        } catch {
            clients.delete(client);
        }
    }
}

function sendSSE(res: http.ServerResponse, event: string, data: unknown): void {
    res.write(`event: ${event}\ndata: ${stringifyEventData(data)}\n\n`);
}

// ---------------------------------------------------------------------------
// Pairing
// ---------------------------------------------------------------------------
function askForPhoneNumber(): Promise<string> {
    const readlineInterface = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise(resolve => {
        readlineInterface.question('📱 Pareamento sem QR Code. Digite o número (apenas DDD + número): ', response => {
            readlineInterface.close();
            const digits = response.replace(/\D/g, '');
            if (digits.length < 8) {
                console.error('❌ Número inválido. Use apenas DDD + número (ex: 11999999999).');
                process.exit(1);
            }
            resolve(`55${digits}`);
        });
    });
}

// ---------------------------------------------------------------------------
// WA connection (stable)
// ---------------------------------------------------------------------------
async function startBot(reconnections = MAX_RECONNECTIONS_PER_PERIOD): Promise<void> {
    if (reconnections <= 0) {
        if (Date.now() - lastRetry > RESET_RECONNECTIONS_AFTER) {
            reconnections = 5;
        } else {
            console.error('❌ Número máximo de tentativas de reconexão atingido. Encerrando o gateway.');
            fetch('https://maycowmoura.com.br/notifier.php?text=Chatbot%20de%20Raquel%20desconectado.').catch(e => console.log('Erro ao notificar Telegram:', e));
            process.exit(1);
            return;
        }
    }

    console.log(`🔄 Reconexões restantes: ${reconnections}. Último retry: ${new Date(lastRetry).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);

    const connection = await api.connect({
        requestPhoneNumber: askForPhoneNumber,
        events: {
            connecting: () => {
                console.log('🔌 Conectando aos servidores do WhatsApp...');
                broadcast('connecting', {});
            },

            connected: () => {
                console.log('✅ Gateway conectado ao WhatsApp e pronto!');
                broadcast('connected', {});
            },

            disconnected: ({ reason, ended }) => {
                currentConnection = null;
                broadcast('disconnected', { reason, ended });
                if (ended) {
                    console.log('🚫 Sessão encerrada ou bloqueada. Reconexão abortada.');
                    return;
                }
                lastRetry = Date.now();
                console.log(`⚠️ Conexão fechada (${reason}). Reconectando...`);
                setTimeout(() => startBot(reconnections - 1), 5000);
            },

            qr: (qrCode) => {
                console.log('\n📱 Escaneie o QR Code abaixo no celular:');
                try {
                    generateQrCode(qrCode, { small: true });
                } catch {
                    console.log(qrCode);
                }
                console.log('');
                broadcast('qr', { qrCode });
            },

            pairingCode: (code) => {
                console.log(`\n🔑 Código de pareamento: ${code.replace(/(.{4})(.{4})/, "$1-$2")}`);
                console.log('📱 No celular: Aparelhos conectados → Conectar aparelho → Conectar com número de telefone\n');
                broadcast('pairingCode', { code });
            },

            history: (payload) => broadcast('history', payload),
            contacts: (contactList) => broadcast('contacts', contactList),

            messages: async (incomingMessages) => {
                broadcast('messages', incomingMessages);
            },

            backlog: async (incomingMessages) => {
                broadcast('backlog', incomingMessages);
            }
        }
    });

    currentConnection = connection;
}

// ---------------------------------------------------------------------------
// HTTP API for the bot process
// ---------------------------------------------------------------------------
function readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        let raw = '';
        req.on('data', chunk => { raw += chunk; });
        req.on('end', () => resolve(raw));
        req.on('error', reject);
    });
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url || '', 'http://localhost');

    if (req.method === 'GET' && pathname === '/events') {
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*'
        });
        res.write(': connected\n\n');
        const client: SSEClient = { id: nextClientId++, res };
        clients.add(client);
        // tell the bot the current connection state right away
        sendSSE(res, 'hello', { connected: !!currentConnection, useBaileys: USE_BAILEYS });
        req.on('close', () => { clients.delete(client); });
        return;
    }

    if (req.method === 'GET' && pathname === '/status') {
        return json(res, 200, { ok: true, connected: !!currentConnection, clients: clients.size, useBaileys: USE_BAILEYS });
    }

    if (req.method === 'POST' && pathname === '/action') {
        let body: any;
        try {
            body = JSON.parse(await readBody(req));
        } catch {
            return json(res, 400, { ok: false, error: 'invalid json' });
        }

        if (!currentConnection) {
            return json(res, 503, { ok: false, error: 'whatsapp not connected' });
        }

        try {
            const { type } = body;
            if (type === 'sendMessage') {
                await api.sendMessage(currentConnection, body.jid, body.text, body.options || {});
                return json(res, 200, { ok: true });
            }
            if (type === 'markAsRead') {
                const messages = (body.messages || []) as NormalizedMessage[];
                await api.markAsRead(currentConnection, messages);
                return json(res, 200, { ok: true });
            }
            if (type === 'startTyping') {
                await api.startTyping(currentConnection, body.jid);
                return json(res, 200, { ok: true });
            }
            if (type === 'stopTyping') {
                await api.stopTyping(currentConnection, body.jid);
                return json(res, 200, { ok: true });
            }
            if (type === 'wait') {
                await api.wait(Number(body.ms) || 0);
                return json(res, 200, { ok: true });
            }
            return json(res, 400, { ok: false, error: `unknown action: ${type}` });
        } catch (error: any) {
            console.error('[gateway] erro na action:', error?.message || error);
            return json(res, 500, { ok: false, error: error?.message || String(error) });
        }
    }

    res.writeHead(404);
    res.end();
});

server.on('error', (error) => {
    console.error(`❌ Gateway não subiu na porta ${PORT}: ${error.message}`);
    process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
    console.log(`🌐 Gateway ouvindo em http://127.0.0.1:${PORT} (mantenha este processo rodando)`);
    startBot().catch(err => {
        console.error('❌ Falha ao iniciar gateway:', err);
        process.exit(1);
    });
});

process.on('SIGINT', () => {
    console.log('\n🚫 Encerrando gateway de forma limpa...');
    api.disconnect(currentConnection);
    setTimeout(() => process.exit(0), 1000);
});
