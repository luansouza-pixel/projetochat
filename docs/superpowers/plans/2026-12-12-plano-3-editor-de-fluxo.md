# Editor de fluxo funcional Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar, simular e publicar no painel um fluxo de passos com ramificações que o bot executa nas conversas do WhatsApp depois que o acesso é liberado.

**Architecture:** Um motor puro (`avancar`) recebe definição + estado + entrada e devolve saídas, novo estado e ação (transferir/encerrar). O recebimento chama o motor enquanto a conversa está no BOT; o simulador da tela chama o mesmo motor no navegador sobre o rascunho. Rascunho e publicado ficam no `Fluxo`; o estado na `Conversa.fluxoEstado`.

**Tech Stack:** Next 16 (pages router), Prisma 6, PostgreSQL, Vitest 3, React.

**Spec:** `docs/superpowers/specs/2026-12-12-qrcode-e-editor-de-fluxo-design.md` (§6)

## Global Constraints

- Tipos de passo: `mensagem`, `menu`, `pergunta`, `transferir`, `horario`, `encerrar` (formato da spec §6.1).
- Reinício: sem estado, versão diferente ou parado > 30 min (`TEMPO_LIMITE_MS = 30*60*1000`).
- Palavra "menu" (sem acento/maiúsculas, texto inteiro) volta ao início.
- Menu: 1–9 opções; texto = `texto + '\n\n' + opcoes.map((o,i) => `${i+1} - ${o.rotulo}`).join('\n')`.
- Textos fixos: `TEXTO_INVALIDO = 'Não entendi. Responda com o número de uma das opções.'`; `TEXTO_CHAMANDO_ATENDENTE = 'Vou chamar um atendente para te ajudar.'`.
- 2 respostas inválidas seguidas no mesmo passo → `TEXTO_CHAMANDO_ATENDENTE` + transferir ao departamento padrão.
- Máximo 20 passos automáticos por chamada → transferir ao departamento padrão.
- Horário no fuso `America/Sao_Paulo`.
- Variáveis nos textos: `{nome}`, `{vendedor}`, `{<variavel>}`; desconhecida vira vazio.
- Só fluxo `ativo` com `publicadoEm` roda no WhatsApp. Permissão `config.fluxos`.
- Comandos com o prefixo do PATH do Node; sem git (commit = linha no ledger).

## Review Focus

- Editar o fluxo enquanto há conversas no meio dele → publicar muda a versão e elas recomeçam do início (não caem em passo inexistente).
- Passo apagado que era o `inicio` → publicação recusada com problema claro.
- Mídia sem legenda respondendo a pergunta/menu → conta como inválida, não grava variável vazia.
- Instalador sem vendedor no cadastro + "transferir ao vendedor" → departamento padrão.
- Ativação do código seguida do fluxo → texto "ativado" sai antes das boas-vindas (ordem da fila).

---

### Task 1: Rascunho e publicação no banco

**Files:** Modify `prisma/schema.prisma` (`Fluxo.rascunho Json?`, `Fluxo.publicadoEm DateTime?`), migração `fluxo_rascunho`.

- [ ] **Step 1:** migração (`--create-only` + `migrate deploy` + `generate`); `npm run test:banco` verde.

### Task 2: Tipos e validação

**Files:** Create `lib/fluxo/tipos.ts`, `lib/fluxo/validar.ts`; Test `tests/fluxo-validar.test.ts`

**Interfaces:**
- Produces (`tipos.ts`): `Definicao`, `Passo` (união da spec §6.1, todos com `id: string; nome: string`), `EstadoFluxo = { fluxoId: number; versao: number; passo: string|null; variaveis: Record<string,string>; erros: number; atualizadoEm: string }`, `DestinoTransferencia = { tipo:'departamento'; departamentoId: number } | { tipo:'vendedor' } | { tipo:'padrao' }`.
- Produces (`validar.ts`): `validarDefinicao(valor: unknown, departamentos: number[]): { definicao: Definicao|null; problemas: string[] }` (problemas em português, citando o nome do passo).

- [ ] **Step 1: testes** — modelo válido → `problemas: []`; `inicio` inexistente → `'O passo inicial não existe.'`; id repetido; `proximo` apontando para passo inexistente → `'"Boas-vindas": o próximo passo não existe.'`; menu sem opções e com 10; opção sem rótulo; pergunta com variável inválida (`/^[a-z_][a-z0-9_]{0,29}$/`) ou reservada (`nome`, `vendedor`); departamento fora da lista; horário `'25:00'` ou `inicio >= fim` ou `dias` vazio; ciclo só de mensagem/horário → `'Há um caminho que se repete sem esperar resposta: …'`; entrada não-objeto → `'Definição inválida.'`.
- [ ] **Step 2:** `npm test -- tests/fluxo-validar.test.ts` → FAIL. **Step 3:** implementar. **Step 4:** → PASS.

### Task 3: Motor

**Files:** Create `lib/fluxo/motor.ts`; Test `tests/fluxo-motor.test.ts`

**Interfaces:**
- Consumes: tipos da Task 2.
- Produces: `avancar(definicao: Definicao, estado: EstadoFluxo|null, entrada: { texto?: string }, contexto: { fluxoId: number; versao: number; agora: Date; nome: string; vendedor: string|null }): { estado: EstadoFluxo; saidas: string[]; acao?: { tipo:'transferir'; destino: DestinoTransferencia; texto?: string } | { tipo:'encerrar' } }`; `TEXTO_INVALIDO`, `TEXTO_CHAMANDO_ATENDENTE`, `TEMPO_LIMITE_MS`.

- [ ] **Step 1: testes** (definição de teste: mensagem "Olá {nome}!" → menu [1 Orçamento → pergunta `itens` → transferir vendedor; 2 Lojas → mensagem → menu; 3 Sair → encerrar]):
  - sem estado, "oi" → saídas `['Olá João!', '<texto do menu>\n\n1 - Orçamento\n2 - Lojas\n3 - Sair']`, estado no menu
  - "1" → saída da pergunta; "2 caixas" → `acao` transferir vendedor, `variaveis.itens='2 caixas'`
  - "orçamento"/"ORCAMENTO" (rótulo sem acento) escolhe a opção 1
  - "9" → `[TEXTO_INVALIDO + menu]`, `erros:1`; segunda inválida → `[TEXTO_CHAMANDO_ATENDENTE]` + transferir `{tipo:'padrao'}`
  - "menu" no meio da pergunta → recomeça (boas-vindas + menu)
  - estado com `atualizadoEm` 31 min atrás → recomeça; 29 min → continua
  - versão diferente → recomeça
  - pergunta com `texto` vazio (mídia) → inválida
  - "3" → `acao: {tipo:'encerrar'}` com texto do passo nas saídas
  - horário: sexta 17:59 (America/Sao_Paulo) → `dentro`; sexta 18:00 → `fora`; domingo → `fora`
  - laço de mensagens (A→B→A, sem validação) → para em 20 passos e transfere `padrao`
  - `{vendedor}` sem vendedor → `''`
- [ ] **Step 2:** → FAIL. **Step 3:** implementar. **Step 4:** → PASS.

### Task 4: Modelo do instalador

**Files:** Create `lib/fluxo/modelo.ts`; Test `tests/fluxo-motor.test.ts`

**Interfaces:** Produces `modeloInstalador(departamentoPadraoId: number|null): Definicao` (conteúdo da spec §6.4; transferência fora do horário = `{tipo:'padrao'}`).

- [ ] **Step 1: testes** — `validarDefinicao(modeloInstalador(1), [1])` sem problemas; quarta 10:00, "oi" → boas-vindas + menu; "1" → pergunta; "cabo 10m" → transferir vendedor; sábado 13:00 → texto fora do horário + transferir `padrao`.
- [ ] **Step 2–4:** FAIL → implementar → PASS.

### Task 5: API de fluxos

**Files:** Create `pages/api/fluxos/index.ts`, `pages/api/fluxos/[id].ts`, `lib/fluxo/api.ts` (helpers); Test `tests/fluxos.banco.test.ts`

**Interfaces:**
- `GET /api/fluxos` → `[{ id, nome, ativo, versao, publicadoEm, temAlteracoes, canais: [{id, nome}] }]`
- `POST /api/fluxos {nome}` → 201 com `rascunho = modeloInstalador(config.departamentoPadraoId)`, `publicadoEm: null`
- `GET /api/fluxos/[id]` → `{ id, nome, ativo, versao, publicadoEm, rascunho, definicao }`
- `PUT /api/fluxos/[id] {nome?, ativo?, rascunho?}` → rascunho só precisa ser objeto com `passos` array (≤ 200 passos, JSON ≤ 200 KB); validação completa só ao publicar
- `POST /api/fluxos/[id]?acao=publicar` → valida o rascunho; problemas → 400 `{ erro:'O fluxo tem problemas e não foi publicado.', problemas }`; ok → `definicao = rascunho`, `versao += 1`, `publicadoEm = agora`
- `DELETE /api/fluxos/[id]` → apaga (canais ficam sem fluxo pelo `SetNull`)
- Tudo com `config.fluxos`, filtrado por empresa; auditoria `criar`/`editar`/`publicar`/`excluir` (sem a definição inteira).
- `temAlteracoes` = rascunho diferente da definição publicada (comparação por `JSON.stringify`).

- [ ] **Step 1: testes** — criar → rascunho com o modelo; publicar o modelo → `versao 2`, `publicadoEm`; PUT com passo apontando para inexistente e publicar → 400 com problema; fluxo de outra empresa → 404; PUT `rascunho:'x'` → 400; DELETE → canal com `fluxoId null`.
- [ ] **Step 2–4:** FAIL → implementar → PASS.

### Task 6: Fluxo no recebimento

**Files:** Create `lib/fluxo/executar.ts`; Modify `lib/whatsapp/receber.ts`; Test `tests/fluxo-execucao.banco.test.ts`

**Interfaces:**
- Produces: `executarFluxo(p: { conversaId: number; canal: Canal; autorizado: { nome: string; vendedorId: number|null }; texto?: string; agora: Date; departamentoPadraoId: number|null }): Promise<boolean>` — `false` quando o canal não tem fluxo ativo publicado (quem chamou segue para a fila como hoje).
- Comportamento: lê `Conversa.fluxoEstado`, chama `avancar`, enfileira cada saída (origem `BOT`, em ordem), grava o estado; `transferir` → `updateMany` BOT→FILA com departamento (`departamento` = o do destino; `vendedor` = `operadorId` vendedor + departamento padrão, sem vendedor = só departamento padrão; `padrao` = departamento padrão) e nota de sistema `Transferido pelo fluxo. Respostas: itens: 2 caixas; …` (ou `Transferido pelo fluxo.`); `encerrar` → FINALIZADO + `finalizadaEm` + nota `Conversa encerrada pelo fluxo.`.
- `receber.ts`: em `liberado` → `if (!(await executarFluxo(...))) encaminharParaFila(...)`; em `ativar` → resposta `ativado` antes, depois `executarFluxo` (sem fluxo → fila, como hoje), mantendo "estado primeiro": `ativadoEm` gravado antes.

- [ ] **Step 1: testes** (canal com fluxo do modelo publicado, número ativado, `agora` quarta 10:00 BRT):
  - "oi" → 2 SAIDA BOT na ordem (boas-vindas, menu), conversa segue BOT, `fluxoEstado.passo` = menu
  - "1" e depois "cabo 10m" → FILA, `operadorId` = vendedor, nota com `itens: cabo 10m`
  - autorizado sem vendedor → FILA departamento padrão, `operadorId null`
  - 2 inválidas → FILA departamento padrão
  - canal sem fluxo → FILA direto (comportamento do Plano 1)
  - fluxo publicado mas `ativo:false` → FILA direto
  - ativação por código com fluxo → SAIDAs: texto de ativado, boas-vindas, menu (nessa ordem)
  - conversa já em FILA recebendo "oi" → nenhuma saída nova do fluxo
- [ ] **Step 2–4:** FAIL → implementar → PASS; `npm test` e `npm run test:banco` verdes.

### Task 7: Tela do editor

**Files:** Replace `components/config/ConfigFluxo.tsx` por `components/config/fluxo/{ConfigFluxo,ListaPassos,EditorPasso,Simulador}.tsx` (ajustar import em `TelaConfiguracoes.tsx`); Modify `components/config/ConfigCanais.tsx` (seletor de fluxo no formulário); Delete `lib/fluxoEngine.ts`, `pages/api/bot.ts` e a linha `GEMINI_API_KEY` do `.env.example`.

- [ ] **Step 1:** tela conforme spec §6.4: seletor de fluxo + "Novo fluxo"; estado "Publicado vN · alterações não publicadas"; lista de passos (★ início, selecionar, subir/descer, excluir com aviso de referências, "+ Adicionar passo" com escolha de tipo, "Definir como início"); editor por tipo (texto com dica das variáveis; opções do menu com rótulo + "vai para"; departamento/vendedor; dias e horas; variável); simulador com o motor sobre o rascunho (`nome:'Instalador Teste'`, `vendedor:'Vendedor Teste'`), mostrando a ação final ("→ Transferido para Vendas"); "Salvar rascunho", "Publicar" (lista de problemas do 400), "Excluir fluxo" (confirmação); aviso ao sair com alterações não salvas.
- [ ] **Step 2:** `tsc` e `eslint` sem erros.
- [ ] **Step 3: navegador** — criar fluxo pelo modelo, simular o caminho do orçamento até a transferência, quebrar uma opção e ver a publicação recusada com o problema, corrigir e publicar (v2), vincular ao canal no formulário do canal.
- [ ] **Step 4: ponta a ponta** (com o canal QR do Plano 2 conectado pelo usuário): mensagem do celular do instalador cadastrado → recebe boas-vindas e menu, escolhe "1", é transferido ao vendedor; conversa aparece na fila do painel com a nota das respostas.
