# Plano 7 — Assistente de IA no WhatsApp: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Passo "Assistente de IA" no fluxo do bot, que entende texto livre, com liga/desliga por número autorizado.

**Architecture:** O motor (`lib/fluxo/motor.ts`) continua puro e síncrono. No passo novo ele devolve a ação `interpretar`; quem chamou (servidor ou simulador) obtém a `Intencao` e a devolve em `continuarAposInterpretacao`, que pode pedir `consultar` como hoje. A IA só classifica; todo texto vem do sistema.

**Tech Stack:** Next 16.2 (pages router), React 19, Prisma 6.19 / PostgreSQL, Vitest, API REST do Gemini.

**Spec:** `docs/superpowers/specs/2026-12-28-assistente-whatsapp-design.md`

## Global Constraints

- Next 16: ler o guia relevante em `node_modules/next/dist/docs/` antes de escrever rota.
- Nunca mostrar, registrar ou devolver ao navegador `GEMINI_API_KEY`, credenciais do ERP ou `CHAVE_MESTRA`.
- Ao Gemini vão só as falas do cliente: nunca nome, telefone, preço, estoque ou respostas do bot.
- Limites: 5 falas; busca de 100 caracteres; 8 s para a IA; 10 mensagens por minuto por número.
- Assistente desligado por padrão. Textos em português do Brasil.
- Migração só aditiva, com `prisma migrate deploy`. Nunca `migrate reset`. `prisma generate` exige o painel parado (parar só o que esta sessão iniciou).
- Bash: `export PATH="/c/Program Files/nodejs:$PATH"`. Unitários: `npm test`. Banco: `npm run test:banco`. Rodar as verificações finais em paralelo.
- Fora dos commits: `.claude/`, `desktop/.tmp-build/`, `x`.

## Review Focus

1. **Atendente assume a conversa enquanto a IA ou o ERP responde.** Nenhuma mensagem do bot sai depois (Task 4).
2. **Assistente desligado com o cliente parado no passo.** A próxima mensagem segue pelo caminho "desligado" (Task 2).
3. **Gemini devolve JSON inválido, intenção desconhecida ou `buscar` sem texto.** Nunca quebra a conversa: modo simples ou `nao_entendi` (Task 1).
4. **Fluxo em que o caminho "desligado" volta ao próprio passo.** Seria um laço sem espera: a publicação acusa (Task 2).
5. **Rajada de mensagens.** Um aviso só, sem chamar a IA nem o ERP (Task 4).

---

### Task 1: Interpretar a mensagem do cliente

**Files:**
- Create: `lib/assistente/interpretar.ts`, `lib/assistente/limparBusca.ts`
- Modify: `lib/fluxo/tipos.ts`, `lib/assistente/gemini.ts`
- Test: `tests/assistente-interpretar.test.ts`

**Interfaces:**
- Produces, em `lib/fluxo/tipos.ts`: `type Intencao = { tipo: 'buscar'; busca: string } | { tipo: 'saudacao' | 'orcamento' | 'atendente' | 'nao_entendi' }`
- Produces: `limparBusca(texto: string): string`
- Produces: `interpretarMensagem(falas: string[], dep: { chave?: string; modelo?: string; fetchImpl?: typeof fetch }): Promise<Intencao>`
- `chamarGemini` ganha a opção `tempoLimiteMs?: number` (padrão atual: 20000).

- [ ] **Step 1: Testes que falham.** Usar um `geminiFalso` como o de `tests/assistente.test.ts`, com resposta `{ candidates: [{ content: { parts: [{ text: JSON.stringify(x) }] } }] }`:

```ts
expect(limparBusca('Bom dia, tem cabo pp 2x1,5 aí?')).toBe('cabo pp 2x1,5');
expect(limparBusca('qual o preço do 10234?')).toBe('10234');
expect(limparBusca('fita de aço')).toBe('fita de aço'); // só limpa as pontas
expect(limparBusca('boa tarde!')).toBe('');

// com IA
{ intencao: 'buscar', busca: 'cabo pp 4mm' } → { tipo: 'buscar', busca: 'cabo pp 4mm' }
{ intencao: 'atendente' } → { tipo: 'atendente' }
{ intencao: 'buscar', busca: ' ' } → { tipo: 'nao_entendi' }
busca de 300 caracteres → 100 caracteres
// o corpo enviado tem no máximo as 5 últimas falas, todas com role 'user'

// modo simples: sem chave (fetch não é chamado), HTTP 429, texto que não é JSON, intencao 'outra'
['Bom dia, tem cabo pp?'] → { tipo: 'buscar', busca: 'cabo pp' }
['oi'] → { tipo: 'saudacao' }
```
- [ ] **Step 2:** `npx vitest run tests/assistente-interpretar.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3: Implementar.** Pedido ao Gemini com `generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema }` (`intencao` STRING com `enum` das 5 intenções; `busca` STRING), `tempoLimiteMs: 8000`. A instrução explica as intenções, manda usar as falas anteriores só para completar a última e trata o texto do cliente como dado, não como ordem. Em falha, registrar só o nome do erro. `limparBusca` tira repetidamente, das duas pontas, pontuação e as palavras: oi, ola, bom, boa, dia, tarde, noite, tem, teria, voces, vc, vcs, ai, quero, queria, preciso, qual, quanto, custa, preco, valor, estoque, o, a, os, as, do, da, de, um, uma, por, favor, me, ver (comparação por `normalizar`; o miolo fica como digitado).
- [ ] **Step 4:** mesmo comando → PASS; `npx vitest run tests/assistente.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(assistente): interpreta a mensagem do cliente sem escrever resposta`.

### Task 2: Passo "assistente" no motor, na validação e na edição

**Files:**
- Modify: `lib/fluxo/tipos.ts`, `lib/fluxo/motor.ts`, `lib/fluxo/validar.ts`, `lib/fluxo/edicao.ts`
- Test: `tests/fluxo-assistente.test.ts`

**Interfaces:**
- Consumes: `Intencao`.
- Produces: `PassoAssistente = PassoBase & { tipo: 'assistente'; texto: string; tabela: string; proximo: string | null; desligado: string | null; orcamento?: string | null }`, incluído em `Passo` e `TIPOS_PASSO`.
- Produces: `EstadoFluxo.assistente?: { falas: string[] }`; `ContextoFluxo.assistente?: boolean` (ausente = desligado).
- Produces: `AcaoFluxo` ganha `{ tipo: 'interpretar'; falas: string[] }`.
- Produces: `continuarAposInterpretacao(definicao: Definicao, estado: EstadoFluxo, intencao: Intencao, ctx: ContextoFluxo): ResultadoFluxo`; para `buscar`, devolve a ação `consultar` com a busca e a tabela do passo.
- Produces, textos: `TEXTO_ASSISTENTE_AJUDA = 'Me diga o código ou o nome do produto que você procura. Para falar com uma pessoa, digite *atendente*.'`; `TEXTO_ASSISTENTE_NAO_ENTENDI = 'Não entendi. Escreva o código ou o nome do produto, ou digite *atendente* para falar com uma pessoa.'`; `TEXTO_ASSISTENTE_SO_TEXTO = 'Por enquanto só entendo mensagens escritas. Escreva o código ou o nome do produto.'`

- [ ] **Step 1: Testes que falham**, um por comportamento:
  - desligado: `avancar` não mostra o texto do passo e segue para `desligado`; estado parado no passo com `assistente: false` também segue para `desligado`;
  - ligado: mostra o texto e para; a mensagem livre devolve `interpretar` com as falas acumuladas, no máximo 5;
  - `buscar` → `consultar` `{ busca, tabela }` e `variaveis.produto = busca`; `continuarAposConsulta` no passo: 1 produto mostra detalhe e opções, vários mostram a lista, nenhum continua no passo, falha chama atendente;
  - com a lista na tela, `2`, `o 2` e `item 2` escolhem sem ação; `cabo 2` devolve `interpretar`;
  - no detalhe, 1 vai ao orçamento com `produtoEscolhido`, 2 volta ao passo, 3 vai a `proximo`;
  - `atendente` digitado e intenção `atendente` transferem ao departamento padrão com `TEXTO_CHAMANDO_ATENDENTE`; `menu` recomeça o fluxo;
  - `orcamento` com e sem passo de orçamento; `saudacao` responde `TEXTO_ASSISTENTE_AJUDA`;
  - `nao_entendi` uma vez avisa, duas seguidas transferem, e uma busca entendida no meio zera a conta; texto vazio, ou só o marcador de mídia sem legenda (`[imagem]`, `[áudio]`: um único trecho entre colchetes), responde `TEXTO_ASSISTENTE_SO_TEXTO` e conta, sem ação `interpretar`;
  - sair do passo apaga `estado.assistente`;
  - validação: texto vazio, tabela inexistente, `proximo` e `desligado` sem destino, `orcamento` que não é passo de orçamento, e laço `desligado` → mensagem → mesmo passo ("caminho que se repete sem esperar resposta");
  - edição: `novoPasso('assistente', [])` e `removerPasso` limpando `proximo`, `desligado` e `orcamento`.
- [ ] **Step 2:** `npx vitest run tests/fluxo-assistente.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** Extrair de `avancar` o tratamento de lista e detalhe da consulta para uma função usada pelos dois passos. O passo desligado conta em `MAX_PASSOS_AUTOMATICOS`; em `proximosAutomaticos`, o assistente devolve `[p.desligado]`; em `proximosDe`, `proximo`, `desligado` e `orcamento`. Nome: "Assistente de IA"; descrição: "Entende texto livre e busca o produto (liga por número)". Texto padrão: "Oi, {nome}! Me diga o produto que você procura.".
- [ ] **Step 4:** `npx vitest run tests/fluxo-*.test.ts` (sem os `.banco`) → PASS.
- [ ] **Step 5:** Commit `feat(fluxo): passo Assistente de IA no motor`.

### Task 3: Liga/desliga por número

**Files:**
- Create: `prisma/migrations/20261228120000_assistente_por_numero/migration.sql`
- Modify: `prisma/schema.prisma`, `lib/autorizados.ts`, `lib/autorizadosApi.ts`, `pages/api/autorizados/index.ts`, `components/config/ConfigAutorizados.tsx`
- Test: `tests/autorizados.banco.test.ts`

**Interfaces:**
- Produces: `NumeroAutorizado.assistente Boolean @default(false)`, lido e gravado como `testador` em toda a API.

- [ ] **Step 1: Teste que falha:** criar sem o campo devolve `assistente: false`; `PUT` com `true` grava e o `GET` devolve; `PUT` sem o campo não o altera.
- [ ] **Step 2:** `npm run test:banco -- tests/autorizados.banco.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** SQL: `ALTER TABLE "NumeroAutorizado" ADD COLUMN "assistente" BOOLEAN NOT NULL DEFAULT false;`. Parar o painel desta sessão, `npx prisma migrate deploy`, `npx prisma generate`, religar. Na tela, `Marcador` "Assistente de IA" — "Responde sozinho o que este número escrever, no passo Assistente de IA do fluxo." — e "Assistente de IA" na lista.
- [ ] **Step 4:** mesmo comando → PASS; `npx tsc --noEmit` → sem erros.
- [ ] **Step 5:** Commit `feat(autorizados): liga e desliga o assistente por numero`.

### Task 4: Assistente nas conversas do WhatsApp

**Files:**
- Modify: `lib/fluxo/executar.ts`, `lib/assistente/limite.ts`
- Test: `tests/assistente-whatsapp.banco.test.ts`

**Interfaces:**
- Consumes: `interpretarMensagem`, `continuarAposInterpretacao`, `NumeroAutorizado.assistente`.
- Produces: `permitirMensagem(numeroId: number, agora: number): 'sim' | 'avisar' | 'calar'` (10 por minuto; `avisar` uma vez por janela).
- Produces: `TEXTO_MUITAS_MENSAGENS = 'Recebi muitas mensagens seguidas. Espere um minuto e escreva de novo.'`

- [ ] **Step 1: Testes que falham.** Cenário como o de `tests/erp-fluxo.banco.test.ts` (ERP REST local), com `fetch` simulado só para `generativelanguage.googleapis.com`:
  - "tem cabo?" com o assistente ligado responde com o preço da tabela do estado da filial; o corpo enviado ao Gemini não contém nome do cadastro, telefone nem preço, mesmo na segunda pergunta;
  - número desligado segue o outro caminho e o Gemini não é chamado;
  - Gemini com HTTP 500 → busca direta, com resposta de produto;
  - parceiro inativo no Sankhya → recusa fixa, sem chamar o Gemini;
  - conversa assumida (`status: 'ATIVO'`) durante a chamada ao Gemini → nenhuma mensagem do BOT depois e estado da conversa intacto;
  - 11ª mensagem no minuto → `TEXTO_MUITAS_MENSAGENS`; 12ª → nada; Gemini chamado 10 vezes;
  - duas mensagens não entendidas → conversa em `FILA`.
- [ ] **Step 2:** `npm run test:banco -- tests/assistente-whatsapp.banco.test.ts` → FAIL.
- [ ] **Step 3: Implementar em `executarFluxo`.** Ordem: `avancar` → conferir parceiro (agora também para `interpretar`; situação desconhecida segue `semParceiroConferido`) → limite → `interpretarMensagem` → `continuarAposInterpretacao` → `comConsulta` → orçamento. Antes de gravar estado e enviar, a gravação passa a ser `updateMany({ where: { id, status: 'BOT' } })`; contagem 0 encerra sem enviar nada.
- [ ] **Step 4:** o mesmo comando, mais `tests/erp-fluxo.banco.test.ts`, `tests/fluxo-execucao.banco.test.ts` e `tests/orcamento-conversa.banco.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(whatsapp): assistente de IA responde nas conversas`.

### Task 5: Editor e simulador

**Files:**
- Create: `pages/api/fluxos/assistente-simulado.ts`
- Modify: `components/config/fluxo/EditorPasso.tsx`, `components/config/fluxo/Simulador.tsx`, `docs/ROADMAP.md`
- Test: `tests/fluxos.banco.test.ts`

**Interfaces:**
- Produces: `POST /api/fluxos/assistente-simulado { falas: string[] }` → `Intencao`; permissão `config.fluxos`; 400 "Mensagem inválida." se `falas` não for uma lista de 1 a 5 textos de até 500 caracteres; 429 pelo `permitirPedido` do usuário.

- [ ] **Step 1: Testes que falham:** sem chave, `['tem cabo pp?']` → `{ tipo: 'buscar', busca: 'cabo pp' }`; lista vazia, 6 falas e item que não é texto → 400; sem permissão → 403.
- [ ] **Step 2:** `npm run test:banco -- tests/fluxos.banco.test.ts` → FAIL.
- [ ] **Step 3: Implementar** a rota; no editor, os campos do passo ("Texto de abertura", tabela, "Adicionar ao orçamento", "Opção Menu vai para", "Com o assistente desligado vai para") e o aviso do ERP desligado; no simulador, "Assistente ligado" (só aparece se o fluxo tem o passo; começa ligado) e a linha de sistema "IA entendeu: buscar “cabo pp”". Atualizar o ROADMAP, com a recomendação do plano pago do Gemini.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** Commit `feat(fluxo): editor e simulador do Assistente de IA`.

## Verificação final

- [ ] Em paralelo: `npm test`, `npm run test:banco`, `npx tsc --noEmit`, `npx eslint lib pages components tests` → tudo sem erros.
- [ ] No painel, em um fluxo de teste que será apagado depois: passo Assistente no simulador com MT, frase livre de um produto real, escolha "o 2", assistente desligado e "atendente". Conferir o preço com a tela Estoque.
- [ ] Conferir que nenhum dado de teste ficou no banco.
- [ ] Revisão do ramo inteiro antes de integrar.
