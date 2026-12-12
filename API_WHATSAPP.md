# API Padrão de WhatsApp (Baileys ↔ whatsapp-web.js)

O projeto tem **dois adapters** que exportam exatamente a mesma API:

| Arquivo | Biblioteca | Observação |
|---|---|---|
| `baileys.js` | `baileys` | leve, sem navegador — ideal pra Termux/Android |
| `whatsapp-web.js` | `whatsapp-web.js` | usa Puppeteer + Chrome/Chromium |

## 🔀 Como trocar

Abra **`conector.js`** e mude a única linha:

```js
module.exports = require('./baileys.js');      // ou './whatsapp-web.js'
```

Todos os arquivos do projeto importam `./conector.js`. **Nenhum deles importa
`baileys` ou `whatsapp-web.js` diretamente.**

---

## Contrato

### Conexão

```js
const connection = await api.connect({
    requestPhoneNumber, // () => Promise<string>, chamado apenas se precisar parear.
                        // Devolve o número internacional, ex.: '5511999999999'
    events: { ... }
});
```

`api.connect` resolve quando a conexão foi iniciada (não necessariamente
autenticada). Os estados chegam pelos eventos.

#### Eventos

| Evento | Assinatura | Quando dispara |
|---|---|---|
| `connecting` | `()` | começou a conectar |
| `connected` | `()` | sessão autenticada e pronta |
| `disconnected` | `({ reason, code, ended })` | caiu. **`ended: true` ⇒ não reconectar** (logout/ban) |
| `qr` | `(codigoQr: string)` | só quando **não** foi informado número (fica sem pareamento) |
| `pairingCode` | `(code: string)` | código de pareamento pronto (pareamento sem QR) |
| `messages` | `(messages: Message[])` | mensagens recebidas, já normalizadas |
| `contacts` | `({ jid, name }[])` | contatos conhecidos (agenda) |
| `history` | `({ contacts, chats, progress, complete })` | sync do histórico/contatos |

> **Diferença entre adapters:**
> - **Baileys:** emite `contacts`/`history` ao longo da sessão, com `progress`
>   de 0 → 100 em blocos (sync de contatos/chats).
> - **whatsapp-web.js:** emite `history.progress` parcial (0 → 100) durante a
>   tela de loading — esse percentual é o **carregamento dos chats/mensagens
>   offline** feito pelo WhatsApp Web, não a sync de contatos (esta não existe
>   na biblioteca). Ao ficar `connected`, emite `contacts` + `history` com
>   `progress: 100, complete: true` e o backlog de mensagens.
>
> Qualquer erro nesse progresso é apenas logado (`⚠️ Ignorado erro no
> progresso de carregamento`) e nunca derruba a conexão.

#### Demais funções

```js
api.disconnect(connection)                              // encerra limpo
api.sendMessage(connection, jid, text, { quoting })      // quoting = mensagem normalizada
api.markAsRead(connection, messages[])                   // array de mensagens normalizadas
api.startTyping(connection, jid)                         // mostra "digitando"
api.stopTyping(connection, jid)                          // encerra "digitando"
api.wait(ms)                                             // delay
```

`api.markAsRead(connection, messages)` envia o visto das mensagens recebidas.

---

### Mensagem normalizada

Toda mensagem que chega em `events.messages` tem **exatamente** este formato,
independente da biblioteca:

```js
{
    id:        'ABC123',        // id único da mensagem
    key:       <objeto opaco>,  // usado internamente por markAsRead
    jid:       '5511999999999@c.us',  // chat (pra responder)
    sender:    '5511999999999@c.us',  // quem enviou (em grupo: o participante)
    fromMe:    false,
    name:      'João',          // nome de exibição
    text:      'oi',            // texto puro ('' se for mídia sem legenda)
    caption:   null,            // legenda da mídia; em `documento`, o nome do arquivo
    type:      'texto',         // ver abaixo
    timestamp: 1710000000000,   // epoch ms
    raw:       <mensagem original da biblioteca>
}
```

`type` ∈ `'texto' | 'audio' | 'imagem' | 'video' | 'documento' | 'figurinha' | 'outro'`

---

## Arquivos e responsabilidades

| Arquivo | Importa adapter? | Papel |
|---|---|---|
| `conector.js` | ✅ (o único) | ponto de troca |
| `index.js` | ✅ via conector | bootstrap, reconexão, hot-reload, agenda |
| `humanizar.js` | ✅ via conector | fluxo de resposta humanizada |
| `comandos.js` | ❌ | interpreta a mensagem **já normalizada** |
| `fila.js` | ❌ | acumula mensagens por chat |
| `agenda.js` | ❌ | persiste `agenda.json` |

## Navegador (apenas `whatsapp-web.js`)

Ordem de resolução:

1. `PUPPETEER_EXECUTABLE_PATH` (se definido, vence)
2. **Windows:** `Google\Chrome\Application\chrome.exe` → `msedge.exe`
3. **Termux/Android:** `/usr/bin/chromium` e equivalentes (+ `--single-process --no-zygote`)
4. **Linux:** `/usr/bin/chromium`, `google-chrome`, etc.
5. Nada encontrado → o Puppeteer baixa o próprio Chromium

Flags extras: `PUPPETEER_EXTRA_ARGS="--flag1 --flag2"`
