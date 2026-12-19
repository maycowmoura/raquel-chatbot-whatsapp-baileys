// ============================================================================
// gateway-client.ts — Adapter que fala com o gateway (processo estável).
// ============================================================================
// Implementa o mesmo contrato Connector, mas em vez de falar com o WhatsApp
// direto, encaminha as ações para o gateway via HTTP e recebe eventos via SSE.
// Assim a lógica (index/fila/humanizar) roda com hot-reload sem derrubar a WA.
// ============================================================================

import http from 'http';
import { setUseBaileys } from './config';
import type { ConnectOptions, NormalizedMessage } from './types';

const GATEWAY_URL = process.env.GATEWAY_URL || 'http://127.0.0.1:3111';
const RECONNECT_DELAY_MS = 2000;

function postAction(body: unknown): Promise<any> {
    return new Promise((resolve, reject) => {
        const url = new URL('/action', GATEWAY_URL);
        const data = JSON.stringify(body);
        const req = http.request(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(data)
            }
        }, (res) => {
            let raw = '';
            res.on('data', chunk => { raw += chunk; });
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(raw || '{}');
                    if (res.statusCode && res.statusCode >= 400) {
                        reject(new Error(parsed.error || `gateway HTTP ${res.statusCode}`));
                    } else {
                        resolve(parsed);
                    }
                } catch (e) {
                    reject(e);
                }
            });
        });
        req.on('error', reject);
        req.write(data);
        req.end();
    });
}

function connectSSE(
    events: NonNullable<ConnectOptions['events']>,
    onOpen: () => void,
    onHello: (data: { connected?: boolean; useBaileys?: boolean }) => void
): void {
    const url = new URL('/events', GATEWAY_URL);
    let finished = false;
    const scheduleReconnect = (reason: string): void => {
        if (finished) return;
        finished = true;
        console.log(reason);
        setTimeout(() => connectSSE(events, onOpen, onHello), RECONNECT_DELAY_MS);
    };

    const req = http.get(url, {
        headers: { 'Accept': 'text/event-stream' }
    }, (res) => {
        if (res.statusCode !== 200) {
            res.resume();
            scheduleReconnect(`[gateway-client] SSE retornou status ${res.statusCode}. Reconectando em ${RECONNECT_DELAY_MS}ms...`);
            return;
        }
        onOpen();

        let buffer = '';
        let eventName = 'message';
        let dataLines: string[] = [];

        const dispatch = () => {
            if (dataLines.length === 0) { eventName = 'message'; return; }
            const dataStr = dataLines.join('\n');
            dataLines = [];
            const name = eventName;
            eventName = 'message';
            let data: any = {};
            try { data = JSON.parse(dataStr); } catch { data = dataStr; }

            try {
                switch (name) {
                    case 'hello':
                        // gateway tells us if WA is already connected and which adapter is active
                        onHello(data);
                        if (data.connected) events.connected?.();
                        else events.connecting?.();
                        break;
                    case 'connecting': events.connecting?.(); break;
                    case 'connected': events.connected?.(); break;
                    case 'disconnected': events.disconnected?.(data); break;
                    case 'qr': events.qr?.(data.qrCode); break;
                    case 'pairingCode': events.pairingCode?.(data.code); break;
                    case 'history': events.history?.(data); break;
                    case 'contacts': events.contacts?.(data); break;
                    case 'messages': void events.messages?.(data); break;
                    case 'backlog': void events.backlog?.(data); break;
                    default: break;
                }
            } catch (err) {
                console.error('[gateway-client] erro ao tratar evento', name, err);
            }
        };

        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
            buffer += chunk;
            let idx: number;
            while ((idx = buffer.indexOf('\n')) !== -1) {
                let line = buffer.slice(0, idx);
                buffer = buffer.slice(idx + 1);
                if (line.endsWith('\r')) line = line.slice(0, -1);

                if (line === '') {
                    dispatch();
                } else if (line.startsWith(':')) {
                    // comment / keepalive
                } else if (line.startsWith('event:')) {
                    eventName = line.slice(6).trim();
                } else if (line.startsWith('data:')) {
                    dataLines.push(line.slice(5).trimStart());
                }
                // ignore other fields (id, retry)
            }
        });

        res.on('close', () => scheduleReconnect(`[gateway-client] SSE desconectado. Reconectando em ${RECONNECT_DELAY_MS}ms...`));
        res.on('end', () => scheduleReconnect(`[gateway-client] SSE desconectado. Reconectando em ${RECONNECT_DELAY_MS}ms...`));
        res.on('error', () => scheduleReconnect(`[gateway-client] SSE desconectado. Reconectando em ${RECONNECT_DELAY_MS}ms...`));
    });

    req.on('error', (err) => {
        scheduleReconnect(`[gateway-client] Não foi possível conectar ao gateway (${err.message}). Tentando de novo em ${RECONNECT_DELAY_MS}ms...`);
    });
}

/**
 * "Conecta" ao gateway. Resolve quando a conexão SSE é estabelecida.
 * Os eventos do WhatsApp chegam via SSE e são repassados para `events`.
 * `requestPhoneNumber` não é usado aqui (o gateway cuida do pareamento).
 */
export async function connect({ events = {} }: ConnectOptions): Promise<unknown> {
    console.log(`[gateway-client] Conectando ao gateway em ${GATEWAY_URL} ...`);
    await new Promise<void>((resolve) => {
        let opened = false;
        let helloReceived = false;
        const maybeResolve = () => {
            if (opened && helloReceived) resolve();
        };

        connectSSE(
            events,
            () => {
                if (opened) return;
                opened = true;
                console.log('[gateway-client] Conectado ao gateway. Aguardando handshake...');
                maybeResolve();
            },
            (data) => {
                if (typeof data.useBaileys === 'boolean') {
                    setUseBaileys(data.useBaileys);
                }
                if (!helloReceived) {
                    helloReceived = true;
                    console.log(`[gateway-client] Handshake recebido (adapter: ${data.useBaileys ? 'baileys' : 'whatsapp-web.js'}).`);
                }
                maybeResolve();
            }
        );
    });
    // token de conexão opaco (não é usado, as actions vão por HTTP)
    return { gateway: GATEWAY_URL };
}

export async function sendMessage(
    _connection: unknown,
    jid: string,
    text: string,
    { quoting }: { quoting?: NormalizedMessage } = {}
): Promise<unknown> {
    return postAction({ type: 'sendMessage', jid, text, options: quoting ? { quoting } : {} });
}

export async function markAsRead(_connection: unknown, messages: NormalizedMessage[]): Promise<void> {
    await postAction({ type: 'markAsRead', messages });
}

export async function startTyping(_connection: unknown, jid: string): Promise<void> {
    await postAction({ type: 'startTyping', jid });
}

export async function stopTyping(_connection: unknown, jid: string): Promise<void> {
    await postAction({ type: 'stopTyping', jid });
}

export function wait(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export async function disconnect(_connection: unknown): Promise<void> {
    // No-op: o gateway mantém a conexão do WhatsApp. Não derrubamos o WA ao reiniciar o bot.
    console.log('[gateway-client] Bot reiniciando (conexão WhatsApp mantida pelo gateway).');
}
