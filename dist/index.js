"use strict";
// =============================================================================
// index.ts — Ponto de entrada do bot
// =============================================================================
// Este arquivo NÃO conhece nenhuma biblioteca de WhatsApp. Tudo passa pela
// API padronizada do conector (api). Para trocar Baileys <-> whatsapp-web.js
// altere USE_BAILEYS em config.ts.
// =============================================================================
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const readline_1 = __importDefault(require("readline"));
const qrcode_terminal_1 = require("qrcode-terminal");
const agenda_1 = require("./agenda");
const conector_1 = require("./conector");
const config_1 = require("./config");
const comandos_1 = require("./comandos");
const fila_1 = require("./fila");
const webhook_1 = require("./webhook");
let currentConnection = null;
let lastRetry = Date.now();
// Pergunta o número no terminal pra gerar o código de pareamento (DDI 55 fixo)
function askForPhoneNumber() {
    const readlineInterface = readline_1.default.createInterface({ input: process.stdin, output: process.stdout });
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
async function startBot(reconnections = config_1.MAX_RECONNECTIONS_PER_HOUR) {
    if (reconnections <= 0) {
        // se o ultimo retry foi há mais de 1h, então zera os retries
        if (Date.now() - lastRetry > 60 * 60 * 1000) {
            reconnections = 5;
        }
        else {
            console.error('❌ Número máximo de tentativas de reconexão atingido. Encerrando o bot.');
            process.exit(1);
            return;
        }
    }
    console.log(`🔄 Reconexões restantes: ${reconnections}. Último retry: ${new Date(lastRetry).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
    const connection = await conector_1.api.connect({
        // O adapter só chama isso quando a sessão ainda não está pareada
        requestPhoneNumber: askForPhoneNumber,
        events: {
            connecting: () => console.log('⏳ Conectando aos servidores do WhatsApp...'),
            connected: () => {
                console.log('✅ Bot conectado e pronto!');
                (0, webhook_1.startWebhook)();
            },
            disconnected: ({ reason, ended }) => {
                if (ended) {
                    console.log('🛑 Sessão encerrada ou bloqueada. Reconexão abortada.');
                    return;
                }
                lastRetry = Date.now();
                console.log(`⚠️ Conexão fechada (${reason}).`);
                setTimeout(() => startBot(reconnections - 1), 5000);
            },
            qr: (qrCode) => {
                console.log('\n📱 Escaneie o QR Code abaixo no celular:');
                try {
                    (0, qrcode_terminal_1.generate)(qrCode, { small: true });
                }
                catch {
                    console.log(qrCode);
                }
                console.log('');
            },
            pairingCode: (code) => {
                console.log(`\n🔑 Código de pareamento: ${code.replace(/(.{4})(.{4})/, "$1-$2")}`);
                console.log('📲 No celular: Aparelhos conectados → Conectar aparelho → Conectar com número de telefone\n');
            },
            // Delega contatos e histórico para agenda.ts
            history: agenda_1.processHistory,
            contacts: (contactList) => {
                if ((0, agenda_1.updateContactList)(contactList)) {
                    console.log(`📒 Agenda atualizada (${Object.keys(agenda_1.contactAgenda).length} contatos).`);
                }
            },
            // Delega mensagens para comandos.ts (parse) e fila.ts
            messages: async (incomingMessages) => {
                for (const message of incomingMessages) {
                    try {
                        // Defesa adicional: adapters devem filtrar ecos enviados pelo próprio bot.
                        if (message.fromMe || message.text.trim() === '')
                            continue;
                        if (message.jid.endsWith('@g.us'))
                            continue; // grupo
                        if (!message.isRealtime)
                            continue;
                        const { contact, text } = (0, comandos_1.parseMessage)(message);
                        (0, fila_1.enqueue)(connection, message, contact, text);
                    }
                    catch (executionError) {
                        console.error('⚠️ Erro ao enfileirar mensagem:', executionError.message);
                    }
                }
            }
        }
    });
    currentConnection = connection;
}
process.on('SIGINT', () => {
    console.log('\n🛑 Encerrando bot de forma limpa...');
    conector_1.api.disconnect(currentConnection);
    setTimeout(() => process.exit(0), 1000);
});
startBot();
