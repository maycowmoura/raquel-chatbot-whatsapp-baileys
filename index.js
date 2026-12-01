const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestWaWebVersion,
    Browsers
} = require('baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const deleteCache = true

if(deleteCache) delete require.cache[require.resolve('./agenda.js')];
const agenda = require('./agenda.js');

let sockAtual = null;

async function iniciarBot() {
    console.log('🔄 Carregando sessão local...');
    const { state, saveCreds } = await useMultiFileAuthState('auth_info');

    console.log('🌐 Buscando versão mais recente do WhatsApp Web...');
    const { version } = await fetchLatestWaWebVersion();
    console.log(`📡 Usando versão WA Web: ${version.join('.')}`);

    const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: Browsers.ubuntu('Chrome'),
        markOnlineOnConnect: false,
        connectTimeoutMs: 60000,
        keepAliveIntervalMs: 30000,
        syncFullHistory: true
    });

    sockAtual = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
        if (qr) {
            console.log('\n📱 Escaneie o QR Code abaixo:');
            qrcode.generate(qr, { small: true });
        }

        if (connection === 'connecting') {
            console.log('⏳ Conectando aos servidores do WhatsApp...');
        } else if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            const motivo = lastDisconnect?.error?.message || 'Desconhecido';
            const deveReconectar = statusCode !== DisconnectReason.loggedOut;

            console.log(`⚠️ Conexão fechada (Código: ${statusCode} | Motivo: ${motivo}). Reconectando: ${deveReconectar}`);
            if (deveReconectar) setTimeout(iniciarBot, 5000);
        } else if (connection === 'open') {
            console.log('✅ Bot Baileys conectado e pronto!');
        }
    });

    // Delega eventos de contatos e histórico para agenda.js
    sock.ev.on('messaging-history.set', agenda.processarHistorico);
    sock.ev.on('contacts.upsert', (c) => {
        if (agenda.atualizarListaContatos(c)) {
            console.log(`📒 Agenda atualizada (${Object.keys(agenda.agendaContatos).length} contatos).`);
        }
    });
    sock.ev.on('contacts.update', (u) => {
        if (agenda.atualizarListaContatos(u)) {
            console.log('📒 Contato editado salvo na agenda.');
        }
    });

    // Delega mensagens para comandos.js e humanizar.js com hot-reload
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        let processarMensagem;
        try {
            if(deleteCache) delete require.cache[require.resolve('./humanizar.js')];
            if(deleteCache) delete require.cache[require.resolve('./comandos.js')];
            processarMensagem = require('./comandos.js');
        } catch (erroSintaxe) {
            console.error('❌ Erro de sintaxe ao recarregar módulos:', erroSintaxe.message);
            return;
        }

        for (const msg of messages) {
            if (!msg.message || msg.key.fromMe || msg.key.remoteJid === 'status@broadcast') continue;

            try {
                await processarMensagem(sock, msg);
            } catch (erroExecucao) {
                console.error('⚠️ Erro ao executar comando:', erroExecucao.message);
            }
        }
    });
}

process.on('SIGINT', () => {
    console.log('\n🛑 Encerrando bot de forma limpa...');
    if (sockAtual) sockAtual.end(undefined);
    setTimeout(() => process.exit(0), 1000);
});

iniciarBot();
