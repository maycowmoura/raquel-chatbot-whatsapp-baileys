// =============================================================================
// index.ts — Ponto de entrada do bot
// =============================================================================
// Este arquivo NÃO conhece nenhuma biblioteca de WhatsApp. Tudo passa pela
// API padronizada do conector (api). Para trocar Baileys <-> whatsapp-web.js
// altere USE_BAILEYS em config.ts.
// =============================================================================

import readline from 'readline';
import { generate as generateQrCode } from 'qrcode-terminal';
import { getContactAgendaSize, processHistory, updateContactList } from './agenda';
import { api } from './conector';

const useGateway = process.argv.includes('--gateway') || process.env.USE_GATEWAY === '1';
import { MAX_RECONNECTIONS_PER_PERIOD, RESET_RECONNECTIONS_AFTER } from './config';
import { parseMessage } from './comandos';
import { enqueue } from './fila';
import { startWebhook } from './webhook';
import { getStorage } from './storage';

let currentConnection: unknown = null;
let lastRetry = Date.now();

// Pergunta o número no terminal pra gerar o código de pareamento (DDI 55 fixo)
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

async function startBot(reconnections = MAX_RECONNECTIONS_PER_PERIOD): Promise<void> {
    if (reconnections <= 0) {
        // se o ultimo retry foi há mais de 1h, então zera os retries
        if (Date.now() - lastRetry > RESET_RECONNECTIONS_AFTER) {
            reconnections = 5;
        } else {
            console.error('❌ Número máximo de tentativas de reconexão atingido. Encerrando o bot.');
            fetch('https://maycowmoura.com.br/notifier.php?text=Chatbot%20de%20Raquel%20desconectado.').catch(e => console.log('Erro ao notificar Telegram:', e));
            process.exit(1);
            return;
        }
    }


    const connection = await api.connect({
        // O adapter só chama isso quando a sessão ainda não está pareada
        requestPhoneNumber: askForPhoneNumber,
        events: {
            connecting: () => {
                console.log('🔌 Conectando aos servidores do WhatsApp...');
                console.log(`🔄 Reconexões restantes: ${reconnections}. Último retry: ${new Date(lastRetry).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
            },

            connected: () => {
                console.log('✅ Bot conectado e pronto!');
                startWebhook();
            },

            disconnected: ({ reason, ended }) => {
                if (ended) {
                    console.log('🚫 Sessão encerrada ou bloqueada. Reconexão abortada.');
                    return;
                }
                if (useGateway) {
                    // O gateway reconecta o WhatsApp; o gateway-client reconecta o SSE.
                    console.log(`⚠️ WhatsApp desconectado (${reason}). Aguardando reconexão do gateway...`);
                    return;
                }
                lastRetry = Date.now();
                console.log(`⚠️ Conexão fechada (${reason}).`);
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
            },

            pairingCode: (code) => {
                console.log(`\n🔑 Código de pareamento: ${code.replace(/(.{4})(.{4})/, "$1-$2")}`);
                console.log('📱 No celular: Aparelhos conectados → Conectar aparelho → Conectar com número de telefone\n');
            },

            // Delega contatos e histórico para agenda.ts
            history: processHistory,
            contacts: (contactList) => {
                if (updateContactList(contactList)) {
                    console.log(`📇 Agenda atualizada (${getContactAgendaSize()} contatos).`);
                }
            },

            // Delega mensagens para comandos.ts (parse) e fila.ts
            messages: async (incomingMessages) => {
                for (const message of incomingMessages) {
                    try {
                        // Defesa adicional: adapters devem filtrar ecos enviados pelo próprio bot.
                        if (message.fromMe) continue;
                        if (message.jid.endsWith('@g.us')) continue; // grupo
                        if (getStorage().disable_assistent) continue;
                        if (!message.isRealtime) continue;
                        const { contact, apiMessage } = parseMessage(message);
                        enqueue(connection, message, contact, apiMessage);
                    } catch (executionError) {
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
    api.disconnect(currentConnection);
    setTimeout(() => process.exit(0), 1000);
});

startBot();
