const { getContentType } = require('baileys');
const { agendaContatos } = require('./agenda.js');
const { responderHumanizado } = require('./humanizar.js');

module.exports = async function processarMensagem(sock, msg) {
    const jid = msg.key.participant || msg.key.remoteJid;
    const nomeSalvoNoCelular = agendaContatos[jid] || 'Contato não salvo na agenda';
    const nomeContato = msg.pushName || 'Contato';
    console.log(msg);

    console.log(`👤 Número: ${jid} | Perfil: ${nomeContato} | Agenda: ${nomeSalvoNoCelular}`);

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
    // 2. Mensagens de Áudio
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
    // 5. Documentos
    else if (tipoMensagem === 'documentMessage' || tipoMensagem === 'documentWithCaptionMessage') {
        const doc = msg.message.documentMessage || msg.message.documentWithCaptionMessage?.message?.documentMessage;
        const nomeArquivo = doc?.fileName || 'arquivo';
        console.log(`📄 [Documento - ${nomeContato}]: ${nomeArquivo}`);
        await responderHumanizado(sock, msg, `Recebi o documento *${nomeArquivo}*!`);
    }
    // 6. Figurinhas
    else if (tipoMensagem === 'stickerMessage') {
        const isAnimada = msg.message.stickerMessage.isAnimated;
        console.log(`👾 [Figurinha ${isAnimada ? 'Animada' : 'Estática'} - ${nomeContato}]`);
        await responderHumanizado(sock, msg, 'Boa figurinha! 😄');
    }
};
