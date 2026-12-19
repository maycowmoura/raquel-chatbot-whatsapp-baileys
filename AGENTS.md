# AGENTS.md

Guia genérico para agentes de IA ao editar código.

## Objetivo

- Legibilidade em primeiro lugar. O código deve ser óbvio à primeira vista.
- Prefira código claro em vez de código curto/"esperto".
- Mantenha as mudanças consistentes com os padrões que já existem no projeto.
- Por regra, mexa o mínimo possível no código para atender o pedido; faça mudanças amplas só em refatorações grandes/intencionais.

## Regras de idioma

- Siga a convenção de idioma do projeto para identificadores, comentários e textos.
- Se não houver convenção definida, seja consistente com o código existente.

## Regras principais (obrigatórias)

- Funções pequenas, com uma única responsabilidade.
- Se o nome da função precisa de "e", divida em duas.
- Arquivos pequenos e modularizados. Um arquivo = um assunto.
- Coloque configs/constantes no topo do arquivo em `UPPER_SNAKE_CASE`, ou em um arquivo dedicado de config/constantes.
- Sem números/strings "mágicas" no meio da lógica.
- Defina tipos/contratos compartilhados em uma pasta dedicada (apenas tipos, sem lógica de runtime).
- Use arrow function anônima apenas em callbacks (`map`, `filter`, `forEach`, handlers de evento, `setTimeout`, etc.).
- Não use função anônima fora de callback. Dê nome à função.

## Estilo de funções

- Prefira early return para casos de borda; evite aninhamento profundo.
- Mantenha assinaturas de função simples e explícitas.
- Não use parâmetro booleano que muda comportamento (`doThing(value, true)`).
- Quando precisar de comportamento/opções, use um objeto de opções nomeado:

```ts
type SendReportOptions = {
  format?: "pdf" | "csv";
};

export async function sendReport(reportId: string, options: SendReportOptions = {}): Promise<void> {
  // ...
}
```

- Funções públicas/exportadas devem ter parâmetros e retorno tipados.
- Mantenha a função focada: fazer parse OU decidir OU executar efeito colateral. Evite misturar tudo quando possível.

## Nomenclatura

- Use nomes descritivos. Evite abreviações obscuras (`message`, não `msg`).
- Booleanos usam `is`, `has`, `should`, `can`.
- Nomes de função descrevem a ação.
- Um export principal por arquivo quando fizer sentido; helpers ficam privados no mesmo arquivo.

## Constantes e config

- Agrupe constantes por assunto.
- Nomeie constantes pelo significado, não pelo valor.
- Mantenha leitura/default de env em config ou em uma borda dedicada.

## Tipos

- Contratos compartilhados ficam em uma pasta dedicada de tipos.
- Não duplique tipos entre arquivos.
- Evite `any`.
- Dados externos começam como `unknown` até serem validados/estreitados.
- Quando a biblioteca exporta o tipo correto, importe e use esse tipo em vez de recriar.
- Para valores de biblioteca sem tipo exportado estável, use `unknown` na borda e estreite antes de usar.

## Fronteiras de IO (importante)

- IO significa efeitos colaterais fora da computação pura: chamadas de rede, sistema de arquivos, timers, acesso a processo/env, integrações externas, logs de eventos de runtime.
- Mantenha IO nas bordas (arquivos/funções de "boundary").
- Mantenha a lógica central o mais pura possível: entrada -> saída, sem efeitos colaterais escondidos.
- Padrão recomendado:
  - fazer parse/normalizar entrada (puro)
  - decidir o que fazer (puro)
  - executar efeitos colaterais (IO)
- Isso deixa o código mais fácil de ler, testar e depurar.

## Erros e logs

- Trate erros onde existe uma ação/recuperação real.
- Não engula erro silenciosamente. Se ignorar for intencional, deixe o motivo explícito no código/comentário.
- Logue com contexto e dados úteis.
- Prefira prefixo de módulo consistente.
- Inclua timestamp nos logs, no horário `America/Sao_Paulo`.
- Para código novo, prefira um helper pequeno de logger em vez de repetir formatação de timestamp.

## Comentários

- Comentários explicam o "porquê", não o "o quê".
- Mantenha comentários curtos e objetivos.
- Não deixe código morto/comentado. O Git guarda o histórico.

## Imports e organização de arquivos

- Agrupe imports: externos -> internos -> tipos (quando fizer sentido).
- Remova imports não usados.
- Evite arquivos "god". Se um arquivo mistura vários assuntos ou cresceu demais, divida.

## Antes de concluir uma mudança

- Verifique se a mudança foi a menor necessária (sem refatoração fora do escopo).
- Verifique consistência de nomes e legibilidade.
- Verifique se novas constantes/configs não ficaram hardcoded na lógica.
- Verifique se tipos compartilhados estão na pasta de tipos.
- Verifique se as funções estão pequenas e nomeadas.
- Verifique se IO não foi misturado sem necessidade na lógica de decisão/parse.
- Verifique se logs/erros incluem contexto útil.
- Rode testes/typecheck/lint quando relevante.
