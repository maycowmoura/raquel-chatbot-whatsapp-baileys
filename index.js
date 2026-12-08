// =============================================================================
// index.js — Ponto de entrada do bot
// =============================================================================
// Este arquivo NÃO conhece nenhuma biblioteca de WhatsApp. Tudo passa pela
// API padronizada do conector.js. Para trocar Baileys <-> whatsapp-web.js
// basta alterar UMA linha em conector.js.
// =============================================================================
const api = require('./conector.js');
const startWebhook = require('./webhook.js')();
const readline = require('readline');
const { SHOULD_DELETE_CACHE, MAX_RECONNECTIONS_PER_HOUR } = require('./config.js');


if (SHOULD_DELETE_CACHE) delete require.cache[require.resolve('./agenda.js')];
const agenda = require('./agenda.js');
const { fstat } = require('fs');

let currentConnection = null;
let lastRetry = Date.now();

// Pergunta o número no terminal pra gerar o código de pareamento (DDI 55 fixo)
function askForPhoneNumber() {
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

async function startBot(reconnections = MAX_RECONNECTIONS_PER_HOUR) {
    if (reconnections <= 0) {
        // se o ultimo retry foi há mais de 1h, então zera os retries
        if (Date.now() - lastRetry > 60 * 60 * 1000) {
            reconnections = 5;
        } else {
            console.error('❌ Número máximo de tentativas de reconexão atingido. Encerrando o bot.');
            process.exit(1);
            return;
        }
    }

    console.log(`🔄 Reconexões restantes: ${reconnections}. Último retry: ${new Date(lastRetry).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);

    const connection = await api.connect({
        // O adapter só chama isso quando a sessão ainda não está pareada
        requestPhoneNumber: askForPhoneNumber,
        events: {
            connecting: () => console.log('⏳ Conectando aos servidores do WhatsApp...'),

            connected: () => {
                console.log('✅ Bot conectado e pronto!');
                startWebhook();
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
                    require('qrcode-terminal').generate(qrCode, { small: true });
                } catch {
                    console.log(qrCode);
                }
                console.log('');
            },

            pairingCode: (code) => {
                console.log(`\n🔑 Código de pareamento: ${code.replace(/(.{4})(.{4})/, "$1-$2")}`);
                console.log('📲 No celular: Aparelhos conectados → Conectar aparelho → Conectar com número de telefone\n');
            },

            // Delega contatos e histórico para agenda.js
            history: agenda.processHistory,
            contacts: (contactList) => {
                if (agenda.updateContactList(contactList)) {
                    console.log(`📒 Agenda atualizada (${Object.keys(agenda.contactAgenda).length} contatos).`);
                }
            },

            // Delega mensagens para comandos.js (parse) e fila.js com hot-reload
            messages: async (incomingMessages) => {
                let commands, messageQueue;
                try {
                    if (SHOULD_DELETE_CACHE) delete require.cache[require.resolve('./humanizar.js')];
                    if (SHOULD_DELETE_CACHE) delete require.cache[require.resolve('./fila.js')];
                    if (SHOULD_DELETE_CACHE) delete require.cache[require.resolve('./comandos.js')];
                    commands = require('./comandos.js');
                    messageQueue = require('./fila.js');
                } catch (syntaxError) {
                    console.error('❌ Erro de sintaxe ao recarregar módulos:', syntaxError.message);
                    return;
                }

                for (const message of incomingMessages) {
                    try {
                        // Defesa adicional: adapters devem filtrar ecos enviados pelo próprio bot.
                        if (message.fromMe || message.text.trim() === '') continue;
                        if (message.jid.endsWith('@g.us')) continue; // grupo
                        if (!message.isRealtime) continue;
                        const { contact, text } = commands.parseMessage(message);
                        messageQueue.enqueue(connection, message, contact, text);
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
