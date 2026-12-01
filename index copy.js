const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    delay,
    getContentType
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');

/**
 * Simula comportamento humano:
 * Delay inicial -> Marca como lido -> Fica online -> "Digitando..." -> Envia -> Fica Offline
 */
async function responderHumanizado(sock, msg, textoResposta) {
    const remetente = msg.key.remoteJid;

    // 1. Pausa antes de abrir a conversa (1s a 2s)
    await delay(1000 + Math.random() * 1000);

    // 2. Marca a mensagem como lida (risquinhos azuis)
    await sock.readMessages([msg.key]);

    // 3. Fica online e inicia o indicador "digitando..."
    await sock.sendPresenceUpdate('available', remetente);
    await sock.sendPresenceUpdate('composing', remetente);

    // 4. Tempo de digitação proporcional ao tamanho do texto (mín 1.5s, máx 5s)
    const tempoDigitando = Math.min(Math.max(textoResposta.length * 50, 1500), 5000);
    await delay(tempoDigitando);

    // 5. Pausa digitação e envia a mensagem citando a original
    await sock.sendPresenceUpdate('paused', remetente);
    await sock.sendMessage(remetente, { text: textoResposta }/*, { quoted: msg }*/);

    // 6. Aguarda 2 segundos e fica OFFLINE novamente (remove o status "Online")
    await delay(2000);
    await sock.sendPresenceUpdate('unavailable', remetente);
}


const agendaContatos = {};


async function iniciarBot() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info');
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: ['Termux', 'Chrome', '1.0.0'],
        markOnlineOnConnect: false
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            console.log('Escaneie o QR Code abaixo:');
            qrcode.generate(qr, { small: true });
        }

        if (connection === 'close') {
            const deveReconectar = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('Conexão fechada. Reconectando:', deveReconectar);
            if (deveReconectar) {
                iniciarBot();
            }
        } else if (connection === 'open') {
            console.log('✅ Bot Baileys conectado e pronto!');
        }
    });

    // 1. Dispara na conexão inicial (sincroniza a agenda do celular) e quando novos contatos são adicionados
    sock.ev.on('contacts.upsert', (contacts) => {
        for (const contact of contacts) {
            if (contact.name) {
                agendaContatos[contact.id] = contact.name;
            }
        }
        console.log('Agenda de contatos sincronizada:', agendaContatos);
    });

    // 2. Dispara quando você edita o nome de um contato no celular
    sock.ev.on('contacts.update', (updates) => {
        for (const update of updates) {
            if (update.name) {
                agendaContatos[update.id] = update.name;
            }
        }
        console.log('Agenda de contatos atualizada:', agendaContatos);
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        for (const msg of messages) {
            if (!msg.message || msg.key.fromMe || msg.key.remoteJid === 'status@broadcast') continue;


            const jid = msg.key.participant || msg.key.remoteJid;

            // Busca o nome salvo na agenda do celular
            const nomeSalvoNoCelular = agendaContatos[jid] || 'Contato não salvo na agenda';

            console.log(`Número: ${jid} | Salvo como: ${nomeSalvoNoCelular}`);




            const nomeContato = msg.pushName || 'Contato';
            const tipoMensagem = getContentType(msg.message);

            // 1. Mensagens de Texto
            if (tipoMensagem === 'conversation' || tipoMensagem === 'extendedTextMessage') {
                const texto = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
                const comando = texto.trim().toLowerCase();

                console.log(`📩 [Texto - ${nomeContato}]: ${texto}`);

                if (comando === '!oi') {
                    await responderHumanizado(sock, msg, 'Olá! Tudo bem? Como posso ajudar?');
                } else if (comando === '!ajuda') {
                    await responderHumanizado(sock, msg, 'Comandos disponíveis:\n*!oi* - Saudação\n*!ajuda* - Lista de comandos');
                }
            }
            // 2. Mensagens de Áudio (PTT = áudio gravado na hora / audioMessage = arquivo)
            else if (tipoMensagem === 'audioMessage') {
                const isNotaDeVoz = msg.message.audioMessage.ptt;
                console.log(`🎤 [${isNotaDeVoz ? 'Áudio de Voz' : 'Arquivo de Áudio'} - ${nomeContato}]`);
                await responderHumanizado(sock, msg, 'Recebi seu áudio! No momento ainda não consigo ouvir áudios, por favor escreva em texto.');
            }
            // 3. Imagens / Fotos
            else if (tipoMensagem === 'imageMessage') {
                const legenda = msg.message.imageMessage.caption || '(sem legenda)';
                console.log(`🖼️ [Foto - ${nomeContato}]: ${legenda}`);
                await responderHumanizado(sock, msg, 'Recebi sua foto! Já vou dar uma olhada.');
            }
            // 4. Vídeos
            else if (tipoMensagem === 'videoMessage') {
                const legenda = msg.message.videoMessage.caption || '(sem legenda)';
                console.log(`🎥 [Vídeo - ${nomeContato}]: ${legenda}`);
                await responderHumanizado(sock, msg, 'Recebi seu vídeo!');
            }
            // 5. Documentos (PDF, DOCX, ZIP, etc.)
            else if (tipoMensagem === 'documentMessage' || tipoMensagem === 'documentWithCaptionMessage') {
                const doc = msg.message.documentMessage || msg.message.documentWithCaptionMessage?.message?.documentMessage;
                const nomeArquivo = doc?.fileName || 'arquivo';
                console.log(`📄 [Documento - ${nomeContato}]: ${nomeArquivo}`);
                await responderHumanizado(sock, msg, `Recebi o documento *${nomeArquivo}*!`);
            }
            // 6. Figurinhas (Stickers estáticos ou animados)
            else if (tipoMensagem === 'stickerMessage') {
                const isAnimada = msg.message.stickerMessage.isAnimated;
                console.log(`👾 [Figurinha ${isAnimada ? 'Animada' : 'Estática'} - ${nomeContato}]`);
                await responderHumanizado(sock, msg, 'Boa figurinha! 😄');
            }
        }
    });
}

iniciarBot();