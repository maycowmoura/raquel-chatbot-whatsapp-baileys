const { delay } = require('baileys');


function randomBetween(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function responderHumanizado(sock, msg, textoResposta) {
    const remetente = msg.key.remoteJid;

    await delay(randomBetween(2000, 5000));
    await sock.sendPresenceUpdate('available', remetente);
    await sock.readMessages([msg.key]);
    await delay(randomBetween(1000, 2500));
    await sock.sendPresenceUpdate('composing', remetente);

    const tempoDigitando = Math.min(Math.max(textoResposta.length * 50, 1500), 5000);
    await delay(tempoDigitando);

    await sock.sendPresenceUpdate('paused', remetente);
    await sock.sendMessage(remetente, { text: textoResposta }/*, { quoted: msg }*/);

    await delay(randomBetween(3000, 6000));
    await sock.sendPresenceUpdate('unavailable', remetente);
}

module.exports = { responderHumanizado };
