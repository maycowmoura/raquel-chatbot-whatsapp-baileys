# GUIA_CODIGO.md

Guia específico deste projeto (chatbot WhatsApp).

## Objetivo

Este arquivo complementa o `AGENTS.md` com regras e convenções específicas deste projeto.

## Visão geral do projeto

- Entrada: `src/index.ts`
- Troca de conector WhatsApp: `src/conector.ts`
- Config: `src/config.ts`
- Contratos/tipos compartilhados: `src/types/`
- Fila: `src/fila.ts`
- Parse de mensagens: `src/comandos.ts`
- Fluxo de resposta humanizada: `src/humanizar.ts`
- Agenda de contatos: `src/agenda.ts`
- Webhook/storage: `src/webhook.ts`, `src/storage.ts`

## Regra de arquitetura (mais importante)

Não vazar detalhes da biblioteca de WhatsApp para fora dos adapters.

- Adapters: `src/baileys.ts`, `src/whatsapp-web.ts`, `src/gateway-client.ts`
- O resto do projeto deve depender apenas do contrato normalizado (`Connector`, `NormalizedMessage`, etc.) em `src/types/` e `src/conector.ts`.
- Se um objeto específico da biblioteca for necessário, mantenha dentro do adapter.

## Contrato dos adapters

- Qualquer mudança em adapter deve preservar o contrato `Connector`.
- Adapter novo = implementar o mesmo contrato, sem mudar o fluxo do bot.
- Adapters normalizam mensagens recebidas para `NormalizedMessage`.
- `index.ts` deve apenas orquestrar; não deve conhecer APIs do Baileys/whatsapp-web.js.

## Fluxo de mensagem

Fluxo atual (alto nível):

1. Adapter recebe evento do WhatsApp.
2. Adapter normaliza os dados e dispara callbacks.
3. `index.ts` filtra/despacha mensagens.
4. `comandos.ts` faz o parse do conteúdo.
5. `fila.ts` agrupa mensagens por chat e agenda o processamento.
6. `humanizar.ts` chama a IA e envia a resposta de forma humanizada.

Ao mudar comportamento, mantenha essa separação clara.

## Envio humanizado (anti-ban)

Toda resposta de saída deve passar pelo fluxo humanizado.

- Não enviar resposta robótica/instantânea diretamente de lugares aleatórios.
- Manter leitura/delay/digitação/envio centralizados.
- Preservar proteções como `markOnlineOnConnect: false` na config do adapter, quando aplicável.

## Config e constantes

- Config do projeto fica em `src/config.ts`.
- Mantenha flags e limites como constantes nomeadas (`QUEUE_WAIT_MS`, `MEDIA_SIZE_LIMIT`, etc.).
- Novos limites/timeouts/flags devem entrar na config (ou arquivo dedicado de constantes) com nome claro.

## Tipos

- Coloque tipos compartilhados do projeto em `src/types/index.ts` (ou outro arquivo dentro de `src/types/` se crescer).
- Use arquivos de tipo específicos de adapter/lib só para necessidades de tipagem do adapter (ex.: `src/types/baileys.ts`).
- Payloads externos (webhook/API/JSON) devem ser tratados como `unknown` até validar, ou tipados com o tipo da lib quando disponível.

## Storage e webhook

- `webhook.ts` recebe entrada HTTP externa (fronteira de IO).
- `storage.ts` é o dono do estado persistido em runtime (`global_storage.json`).
- Valide/garanta o formato do payload antes de confiar nos campos ao adicionar comportamento novo.
- Não espalhe acesso ao arquivo de storage por módulos sem relação; use `storage.ts`.

## Logs

- Mantenha logs legíveis e consistentes com prefixo de módulo (`[queue]`, `[ai]`, `[webhook]`, etc.).
- Inclua contexto útil (jid/contato/quantidade/status/duração).
- Inclua timestamp nos logs ao criar/atualizar código de log, no horário `America/Sao_Paulo`.
- Formato preferido:

```ts
console.log(`[30/12/2026 12:00:00][queue] Message enqueued; jid=${jid}; size=${queue.messages.length}`);
```

- Não adicione logs de debug ruidosos.

## Nomenclatura e idioma (convenção do projeto)

- Identificadores no código (variáveis, funções, arquivos, tipos): inglês.
- Comentários: português.
- Textos de log/mensagens para usuário podem seguir o estilo que já existe no projeto.
- Nomes de arquivos legados em português podem permanecer (`fila.ts`, `humanizar.ts`, `comandos.ts`, `conector.ts`).

## Checklist de mudança segura

- Mantive detalhes da lib de WhatsApp dentro do adapter?
- Preservei o contrato normalizado?
- Mantive respostas de saída no fluxo humanizado?
- Coloquei novas constantes em config/constantes no topo?
- Coloquei tipos compartilhados em `src/types/`?
- Mantive funções pequenas e legíveis?
- Evitei IO desnecessário no código de decisão/parse?
- Rodei `npm run typecheck` quando relevante?
