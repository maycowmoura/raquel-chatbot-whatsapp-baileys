# WhatsApp Bot com Baileys no Android (Termux)

Este projeto implementa um bot de WhatsApp leve utilizando `@whiskeysockets/baileys` (conexão via WebSocket, sem necessidade de navegador/Chromium), otimizado para rodar 24/7 em dispositivos Android via **Termux** + **PM2**, com foco em **comportamento humanizado** para minimizar riscos de banimento.

---

## 🧠 Contexto e Arquitetura (Para Agentes / IAs)

* **Ambiente de Execução:** Android (ARM64) via Termux (sem acesso root).
* **Biblioteca Principal:** `@whiskeysockets/baileys` (evita o alto consumo de RAM e crashes de sandbox do Puppeteer/Chromium no Android).
* **Gerenciador de Processos:** `pm2` para execução contínua em segundo plano.
* **Desenvolvimento Remoto:** Acesso via `openssh` (porta `8022`) e edição remota via SFTP (`openssh-sftp-server` + extensão `SSH FS` no VS Code ou WinSCP).
* **Diretriz Anti-Ban:** Todas as interações de saída devem obrigatoriamente passar pelo fluxo de humanização (`responderHumanizado`), evitando respostas instantâneas, status online contínuo (`markOnlineOnConnect: false`) e disparos ativos em massa.

---

## 📱 1. Preparação do Ambiente no Android (Termux)

### Instalação de pacotes base e acesso remoto (SSH + SFTP)
Execute no Termux:

```bash
pkg update && pkg upgrade -y
pkg install nodejs openssh openssh-sftp-server -y
```

### Configurar acesso remoto via PC
1. Defina uma senha para o usuário do Termux:
   ```bash
   passwd
   ```
2. Verifique seu usuário e IP local (`wlan0`):
   ```bash
   whoami
   ifconfig
   ```
3. Inicie o servidor SSH (porta padrão `8022`):
   ```bash
   sshd
   ```
4. **Importante (Android):** Puxe a barra de notificações do Android, expanda a notificação do Termux e ative **Acquire wakelock**. Nas configurações do Android, desative a otimização de bateria para o app Termux.

---

## 🚀 2. Instalação do Projeto

```bash
mkdir -p ~/bot-baileys && cd ~/bot-baileys
npm init -y
npm install @whiskeysockets/baileys pino qrcode-terminal
npm install -g pm2
```

---

## 🛡️ 3. Fluxo de Resposta Humanizada (Anti-Ban)

Como o Baileys emula o protocolo WebSocket do WhatsApp Web, comportamentos robóticos (como responder em `0ms` sem ler a mensagem ou ficar "Online" 24h) aumentam a detecção por sistemas anti-spam.

### Regras implementadas no código:
1. **`markOnlineOnConnect: false`**: O bot não mantém o status "Online" travado constantemente; ele fica visível apenas durante o processamento de uma resposta.
2. **Delay de leitura (`1s` a `2s`)**: Simula o tempo humano de perceber a notificação e abrir a conversa antes de marcar como lida.
3. **Confirmação de leitura (`readMessages`)**: Envia o recibo de leitura (risquinhos azuis) antes de começar a digitar.
4. **Presença dinâmica (`composing`)**: Ativa o indicador *"digitando..."* com duração proporcional ao tamanho da mensagem (`50ms` por caractere, limitado entre `1.5s` e `5s`), encerrando com `paused` antes do envio.
5. **Filtro de origem**: Ignora mensagens próprias (`fromMe`) e atualizações de Status (`status@broadcast`).

---

## 💻 4. Código Base (`index.js`)

```javascript
const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    delay
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');

/**
 * Envia mensagens simulando o fluxo natural de um usuário humano:
 * Delay inicial -> Marca como lido -> Fica online -> "Digitando..." -> Envia
 */
async function responderHumanizado(sock, msg, textoResposta) {
    const remetente = msg.key.remoteJid;

    // 1. Pausa antes de abrir a conversa (1s a 2s)
    await delay(1000 + Math.random() * 1000);

    // 2. Marca a mensagem como lida
    await sock.readMessages([msg.key]);

    // 3. Fica online e inicia o indicador "digitando..."
    await sock.sendPresenceUpdate('available', remetente);
    await sock.sendPresenceUpdate('composing', remetente);

    // 4. Tempo de digitação proporcional ao tamanho do texto (mín 1.5s, máx 5s)
    const tempoDigitando = Math.min(Math.max(textoResposta.length * 50, 1500), 5000);
    await delay(tempoDigitando);

    // 5. Encerra digitação e envia a mensagem citando a original
    await sock.sendPresenceUpdate('paused', remetente);
    await sock.sendMessage(remetente, { text: textoResposta }, { quoted: msg });
}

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

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        for (const msg of messages) {
            if (!msg.message || msg.key.fromMe || msg.key.remoteJid === 'status@broadcast') continue;

            const texto = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
            const comando = texto.trim().toLowerCase();

            console.log(`📩 [${msg.pushName || 'Contato'}]: ${texto}`);

            if (comando === '!oi') {
                await responderHumanizado(sock, msg, 'Olá! Tudo bem? Como posso ajudar?');
            } else if (comando === '!ajuda') {
                await responderHumanizado(sock, msg, 'Comandos disponíveis:\n*!oi* - Saudação\n*!ajuda* - Lista de comandos');
            }
        }
    });
}

iniciarBot();
```

---

## ⚙️ 5. Execução e Gerenciamento (PM2)

### Primeira execução (Pareamento via QR Code)
```bash
node index.js
```
Escaneie o QR Code no WhatsApp (**Dispositivos conectados > Conectar um dispositivo**). Após aparecer `✅ Bot Baileys conectado e pronto!`, pressione `Ctrl + C`.

### Rodar em segundo plano com PM2
```bash
pm2 start index.js --name bot-baileys
pm2 save
```

**Comandos úteis:**
* `pm2 status` — Verifica status e uso de memória.
* `pm2 logs bot-baileys` — Acompanha os logs em tempo real.
* `pm2 restart bot-baileys` — Reinicia após alterações no código.

---

## 🖥️ 6. Edição Remota no VS Code (Extensão `SSH FS`)

Como o Termux não suporta o servidor oficial *Remote-SSH* da Microsoft, utilize a extensão **SSH FS** (`Kelvin Schoofs`) conectando via SFTP:

```json
"sshfs.configs": [
    {
        "name": "termux",
        "host": "SEU_IP_LOCAL",
        "port": 8022,
        "username": "SEU_USUARIO_TERMUX",
        "password": "SUA_SENHA_TERMUX",
        "root": "/data/data/com.termux/files/home/bot-baileys",
        "sftpSudo": false
    }
]
```
*(Requer o pacote `openssh-sftp-server` instalado no Termux).*
