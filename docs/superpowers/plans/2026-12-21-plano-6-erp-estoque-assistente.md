# Plano 6 — ERP discreto, Estoque, Orçamentos e Assistente: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Esconder a configuração técnica do ERP de quem não é super admin, melhorar as telas de Estoque e Orçamentos (incluindo montar orçamento pelo painel) e criar o "Assistente de produtos" em Mensagens (Gemini + busca no Sankhya).

**Architecture:**
- A regra de esconder fica no servidor, nas rotas `/api/integracoes/erp*`. A tela só reflete o que recebe.
- O orçamento pelo painel reusa o carrinho e a confirmação do Plano 5, por uma camada nova (`lib/orcamento/painel.ts`).
- O assistente é um módulo sem tela (`lib/assistente/`). Ele recebe o histórico e devolve a resposta e os produtos, com `fetch` e a consulta injetáveis para teste. A rota `/api/assistente` o expõe, e a tela `AssistenteProdutos` o usa dentro de Mensagens.

**Tech Stack:** Next 16.2 (pages router), React 19, Prisma 6.19 / PostgreSQL, Vitest, API REST do Gemini (`generativelanguage.googleapis.com/v1beta`).

**Spec:** `docs/superpowers/specs/2026-12-21-erp-estoque-orcamentos-assistente-design.md`

## Global Constraints

- Next 16: ler o guia relevante em `node_modules/next/dist/docs/` antes de escrever rota ou página.
- Nunca mostrar, registrar ou devolver ao navegador credenciais do ERP, `GEMINI_API_KEY` ou `CHAVE_MESTRA`.
- Sem migração de banco neste plano.
- Copy em português do Brasil. Moeda com `toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })`.
- Testes de banco: arquivos `*.banco.test.ts`, rodados por `npm run test:banco` (usa `DATABASE_URL_TESTE`). Unitários: `npm test`.
- Node: no PowerShell, `$env:Path="C:\Program Files\nodejs;$env:Path"`; no bash, `export PATH="/c/Program Files/nodejs:$PATH"`.
- Antes de rodar testes de banco, o banco local (porta 5433) precisa estar no ar. Nunca parar o painel de outra sessão.
- Ao filtrar a saída de testes por `tail`, usar `set -o pipefail`.
- Modelo Gemini padrão: `gemini-flash-lite-latest`, trocável por `GEMINI_MODELO`. Limite do assistente: 20 pedidos por minuto por usuário. Histórico enviado: as últimas 10 mensagens. Até 3 chamadas de ferramenta por pedido.

## Review Focus

1. **Usuário com `integracoes.gerenciar` que não é super admin** chama o `PUT /api/integracoes/erp`, ou o `testar` com `config` no corpo, direto pela API. Espera-se 403, e nada gravado (teste na Task 2).
2. **Instalador com orçamento aberto pelo WhatsApp** recebe item pelo painel. Espera-se recusa com o número do orçamento, sem misturar os carrinhos (Task 6).
3. **Gemini devolve 429 ou 5xx, ou responde sem texto.** O assistente cai no modo simples e ainda mostra produtos (Task 8).
4. **Mensagem do assistente vazia ou maior que 500 caracteres, e histórico malformado.** Espera-se 400 com mensagem clara, sem chamar o Gemini (Task 9).
5. **Reenviar PDF de orçamento sem conversa ou sem PDF.** Espera-se 400 explicativo, nada na fila (Task 4).

---

### Task 1: Erro do ERP em linguagem simples

**Files:**
- Create: `lib/erp/erroAmigavel.ts`
- Test: `tests/erp-erro-amigavel.test.ts`

**Interfaces:**
- Produces: `erroAmigavel(mensagem: string | null): string | null`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import { erroAmigavel } from '../lib/erp/erroAmigavel';

test('acesso negado vira pedido ao TI com o usuário da API e a entidade', () => {
  expect(erroAmigavel('O Sankhya recusou a leitura de Produto: Acesso negado ao serviço: CRUDServiceProvider.loadRecords para o usuario: 383 - API.ESTOQUE  - Atributo: Produto'))
    .toBe('O usuário da API no Sankhya (API.ESTOQUE) não tem permissão para ler Produto. Peça ao TI do Sankhya para liberar.');
});
test('acesso negado sem entidade usa "os dados"', () => {
  expect(erroAmigavel('Acesso negado ao serviço: DbExplorerSP.executeQuery para o usuario: 383 - API.ESTOQUE'))
    .toBe('O usuário da API no Sankhya (API.ESTOQUE) não tem permissão para ler os dados. Peça ao TI do Sankhya para liberar.');
});
test('sem resposta / tempo esgotado', () => {
  expect(erroAmigavel('O ERP não respondeu em 15 s (tempo esgotado).')).toBe('O Sankhya não respondeu. Tente de novo em alguns minutos.');
});
test('login recusado', () => {
  expect(erroAmigavel('O Sankhya recusou o login (401).')).toBe('O Sankhya recusou o login da API. Confira as credenciais com o administrador.');
});
test('outros passam iguais; null fica null', () => {
  expect(erroAmigavel('Mapeamento errado')).toBe('Mapeamento errado');
  expect(erroAmigavel(null)).toBeNull();
});
```

- [ ] **Step 2: Run it; expect FAIL (module not found)**

Run: `npx vitest run tests/erp-erro-amigavel.test.ts`

- [ ] **Step 3: Implement `erroAmigavel`**

- Acesso negado: `/acesso negado/i`. O usuário vem de `/usuario:\s*\d+\s*-\s*([^\s-][^-]*?)\s*(?:-|$)/i` (sem acento), aparado. A entidade vem de `/Atributo:\s*(\w+)/i` e, sem ela, `"os dados"`.
- Tempo esgotado: `/não respondeu|tempo esgotado|timeout|ECONN|ENOTFOUND|fetch failed/i`.
- Login: `/login/i` junto de `/recus|401|403|inválid/i`.
- Antes, conferir os textos reais em `lib/erp/http.ts` e `lib/erp/sankhya.ts` e ajustar as expressões para cobrir as mensagens que eles geram, com um caso de teste a mais para cada mensagem real.

- [ ] **Step 4: Run it; expect PASS.**

- [ ] **Step 5: Commit** (`feat(erp): erro do ERP em linguagem simples`)

---

### Task 2: Esconder a configuração do ERP no servidor

**Files:**
- Modify: `lib/erp/consultar.ts` (`integracaoPublica`)
- Modify: `pages/api/integracoes/erp/index.ts`, `pages/api/integracoes/erp/testar.ts`
- Test: `tests/erp-oculto.banco.test.ts`

**Interfaces:**
- Consumes: `erroAmigavel` (Task 1).
- Produces:
  - `integracaoPublica(empresaId: number, completa: boolean)`.
    - `completa=true`: o mesmo objeto de hoje, mais `ultimoErroAmigavel: string | null` e `completa: true`.
    - `completa=false`: `{ completa: false, tipo, ativo, ultimoTesteEm, ultimoErroAmigavel, atualizadoEm }`, sem `config`, `credenciaisPreenchidas` nem `ultimoErro`.
  - `POST /api/integracoes/erp/testar` com `{ salvo: true, busca? }` testa a configuração gravada.
- Regra: `completa = ctx.usuario.superAdmin`.
- Testar só com `salvo: true` quando não é super admin. `PUT` só para super admin; os outros recebem `ErroHttp(403, 'Só o administrador da plataforma altera a conexão com o ERP.')`.
- `testar` sem `salvo` e sem ser super admin: 403, mesma mensagem.
- Com `salvo: true`, usar a integração gravada; se não existir, devolver 400 com `'Integração ERP ainda não configurada.'`.

- [ ] **Step 1: Write the failing DB tests**

Use `criarEmpresaTeste`, `sessaoAdmin` (super admin) e um usuário comum com perfil `['integracoes.gerenciar']`, criado como `sessaoCom` em `tests/orcamentos.banco.test.ts`. Mova esse helper para `tests/banco.ts` como `sessaoCom(empresaId, permissoes, filiais?)` e atualize o import em `orcamentos.banco.test.ts`. Grave uma `integracaoErp` com `config` contendo um SQL e `credenciais: { token: cifrar('x') }`.

- `GET` como usuário comum: o corpo não tem as chaves `config`, `credenciaisPreenchidas` e `ultimoErro`, e tem `completa === false`.
- `GET` como super admin: `completa === true`, e `config.sankhya.sql` está presente.
- `PUT` como usuário comum: status 403, e `integracaoErp.atualizadoEm` não muda.
- `POST testar` com `{ config: {...} }` como usuário comum: 403.
- `POST testar` com `{ salvo: true }` como usuário comum, numa integração REST apontando para `http://127.0.0.1:9/`: a resposta não é 403. Pode ser 400 por erro de conexão, porque o que se testa é a permissão.
- O `ultimoErroAmigavel` do GET traduz um `ultimoErro` gravado com o texto de acesso negado da Task 1.

- [ ] **Step 2: Run** `npm run test:banco -- tests/erp-oculto.banco.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** as regras do bloco Interfaces.
- [ ] **Step 4: Run; expect PASS. Also run** `npm run test:banco -- tests/erp-fluxo.banco.test.ts tests/orcamentos.banco.test.ts`, que deve continuar verde.
- [ ] **Step 5: Commit** (`feat(erp): configuracao do ERP so para o administrador da plataforma`)

---

### Task 3: Tela da Integração ERP — cartão de status e "Avançado"

**Files:**
- Modify: `components/config/ConfigErp.tsx`

**Interfaces:**
- Consumes: as formas `completa` / reduzida da Task 2, e `testar` com `{ salvo: true }`.

- [ ] **Step 1: Split the screen in `ConfigErp`.**
  - `dados.completa === false` renderiza `<StatusErp>`, que contém:
    - `Selo` "CONECTADO" (ativo e sem erro), "COM PROBLEMA" (ativo e com erro) ou "DESLIGADA";
    - o nome do ERP ("Sankhya" ou "API REST");
    - "Último teste: …";
    - o `ultimoErroAmigavel` numa caixa de alerta;
    - o botão **Testar conexão**, que chama `testar` com `{ salvo: true }`. A resposta mostra só as 4 linhas do diagnóstico e "N produto(s) em X ms", nunca a amostra crua.
    - texto: "A configuração técnica fica com o administrador da plataforma."
  - `dados.completa === true` renderiza o `Formulario` atual com duas mudanças:
    - no topo, o mesmo cartão de status, com o erro amigável e um `<details>` "Ver mensagem original" contendo `ultimoErro`;
    - as seções Conexão, Sankhya, Orçamentos pelo WhatsApp, API REST, Tabelas de preço e Desempenho ficam dentro de um `<details>` **"Avançado (dados de conexão)"**, fechado por padrão.
  - "Testar conexão" e "Salvar" continuam visíveis fora do `<details>`.
- [ ] **Step 2: Verify:** `npx tsc --noEmit` e `npm run lint` limpos.
- [ ] **Step 3: Verify in the browser**, no preview "painel":
  - como super admin, o "Avançado" abre e fecha, e Salvar e Testar funcionam;
  - criar um usuário de teste com perfil só `integracoes.gerenciar` e entrar com ele: aparece o cartão, sem campo de credencial, SQL ou código;
  - apagar o usuário e o perfil de teste no fim.
- [ ] **Step 4: Commit** (`feat(erp): tela de status e configuracao avancada recolhida`)

---

### Task 4: API de Orçamentos — busca por cliente, resumo do mês e reenvio do PDF

**Files:**
- Modify: `lib/orcamento/api.ts` (`filtrosDaLista`)
- Create: `pages/api/orcamentos/resumo.ts`, `pages/api/orcamentos/[id]/reenviar.ts`
  - Mover `pages/api/orcamentos/[id].ts` para `pages/api/orcamentos/[id]/index.ts`.
  - Conferir no guia de rotas do Next 16 que `[id]/index.ts` e `[id]/reenviar.ts` convivem.
  - Atualizar os imports dos testes.
- Test: `tests/orcamentos.banco.test.ts` (acrescentar)

**Interfaces:**
- Produces:
  - `filtrosDaLista` aceita `cliente` (até 80 caracteres), que vira `clienteNome contains, insensitive`.
  - `GET /api/orcamentos/resumo` → `{ enviados: number; comErro: number; emMontagem: number; totalEnviado: number }`.
    - Conta orçamentos com `criadoEm` a partir do 1º dia do mês corrente às 00:00 de São Paulo (−03:00), dentro de `whereOrcamentosVisiveis(ctx)`.
    - `enviados` = status ENVIADO ou CONVERTIDO; `comErro` = ERRO; `emMontagem` = RASCUNHO.
    - `totalEnviado` = soma de `totalNota` dos enviados.
    - Exportar `inicioDoMes(agora: Date): Date` em `lib/orcamento/api.ts`.
  - `POST /api/orcamentos/[id]/reenviar` (permissão `orcamentos.ver`, mais `atendimento.responder` se existir em `lib/permissoes.ts`; se não existir, só `orcamentos.ver`):
    - só para orçamento visível com `status === 'ENVIADO'`, `conversaId` e `arquivoId`;
    - chama `enfileirar({ conversaId, origem: 'OPERADOR', autorId: ctx.usuario.id, conteudo: { tipo: 'midia', midia: 'documento', arquivoId, legenda: 'Orçamento nº <nunota>' } })`, conferindo a forma exata de `ConteudoSaida` em `lib/whatsapp/tipos.ts`;
    - devolve `{ ok: true }`.
  - Recusas com 400:
    - `'Orçamento sem conversa de WhatsApp: não há para quem reenviar.'`
    - `'Orçamento sem PDF.'`
    - `'Só orçamentos enviados podem ser reenviados.'`

- [ ] **Step 1: Write failing tests**
  - `cliente=mar` acha "Maria" e não "João".
  - `inicioDoMes(new Date('2026-12-21T12:00:00Z'))` vale `2026-12-01T03:00:00.000Z`.
  - O resumo conta só o mês corrente e só os visíveis: um usuário restrito à filial Matriz não conta os da Loja.
  - Reenviar com conversa e arquivo cria 1 `mensagem` SAIDA PENDENTE com aquele `arquivoId`.
  - Sem conversa: 400, e nenhuma mensagem criada.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run test:banco -- tests/orcamentos.banco.test.ts`. Expect PASS.
- [ ] **Step 5: Commit** (`feat(orcamento): busca por cliente, resumo do mes e reenvio do PDF`)

---

### Task 5: Tela de Orçamentos — cartões, busca por cliente e reenviar

**Files:**
- Modify: `components/TelaOrcamentos.tsx`

**Interfaces:**
- Consumes: as rotas da Task 4.

- [ ] **Step 1:** Quatro cartões no topo ("Enviados no mês", "Com erro", "Em montagem", "Total enviado"), lendo `/api/orcamentos/resumo`. Em celular viram 2 por linha.
- [ ] **Step 2:** Campo "Cliente" nos filtros, ao lado de "Instalador". `Filtros` ganha `cliente`, e `urlDaLista` o envia.
- [ ] **Step 3:** No detalhe, botão secundário **"Reenviar PDF ao instalador"**.
  - Habilitado só com status ENVIADO, `arquivo` e conversa. Para isso, o GET de detalhe passa a devolver `conversaId` (acrescentar ao objeto em `[id]/index.ts` e ao tipo `Detalhe`).
  - Desabilitado, mostra o motivo em texto pequeno.
  - Ao enviar: `avisar('PDF na fila de envio.', 'ok')`.
- [ ] **Step 4: Verify:** `npx tsc --noEmit` e `npm run lint` limpos. No navegador, cartões, filtro e botão aparecem, também com tema escuro e em celular.
- [ ] **Step 5: Commit** (`feat(orcamento): resumo, busca por cliente e reenvio na tela`)

---

### Task 6: Orçamento montado pelo painel

**Files:**
- Modify: `lib/erp/parceiro.ts`: `situacaoParceiro(empresaId, codParc, opcoes?: { semCache?: boolean })` repassa `semCache`.
- Create: `lib/orcamento/painel.ts`, `pages/api/orcamentos/painel.ts`
- Test: `tests/orcamento-painel.banco.test.ts`

**Interfaces:**
- Consumes: `carrinhoAberto`, `abrirCarrinho`, `adicionarItem`, `removerItem`, `cancelarCarrinho`, `ErroOrcamento`, `LIMITE_ITENS` (`lib/orcamento/carrinho.ts`); `confirmarOrcamento` (`lib/orcamento/confirmar.ts`); `gerarPdfDoOrcamento` (`lib/orcamento/conversa.ts`).
- Produces (`lib/orcamento/painel.ts`; cada função recebe `ctx: Contexto` e respeita a empresa e as filiais do usuário):
  - `instaladoresParaOrcamento(ctx): Promise<{ id: number; nome: string; codParc: number; testador: boolean }[]>`: números autorizados ativados, com `codParc`, nas filiais visíveis.
  - `carrinhoDoPainel(ctx, numeroAutorizadoId): Promise<CarrinhoComItens | null>`.
    - Se o carrinho aberto do instalador tem `conversaId !== null`, lança `ErroOrcamento('Este instalador está montando o orçamento #<id> pelo WhatsApp. Termine ou cancele por lá.')`.
  - `adicionarPeloPainel(ctx, numeroAutorizadoId, item: { codProd: number; descricao: string; unidade: string | null; quantidade: number })`.
    - Abre o carrinho com `conversaId: null` e o `codParc` do número, se não houver.
    - Quantidade > 0 e ≤ 99999, senão `ErroOrcamento('Quantidade inválida.')`.
  - `removerPeloPainel(ctx, numeroAutorizadoId, codProd)`.
  - `cancelarPeloPainel(ctx, numeroAutorizadoId)`.
  - `gravarPeloPainel(ctx, numeroAutorizadoId, cliente: { nome?: string; telefone?: string }, agora: Date): Promise<{ id: number; nunota: number; arquivoId: number | null }>`. Em ordem:
    1. Se a integração está em modo de teste e o número não é testador: `ErroOrcamento('Modo de teste: só instaladores marcados como testador.')`.
    2. `situacaoParceiro(..., { semCache: true })`. `inativo` → `ErroOrcamento('Parceiro inativo ou bloqueado no Sankhya.')`. `desconhecido` → `ErroOrcamento('Não foi possível conferir o parceiro no Sankhya. Tente de novo.')`.
    3. Grava o nome e o telefone do cliente.
    4. `confirmarOrcamento`.
    5. `gerarPdfDoOrcamento(id, nome)`. Uma falha aqui deixa `arquivoId: null`, sem derrubar a gravação.
- Rota `/api/orcamentos/painel` (permissão `orcamentos.ver`):
  - `GET ?numero=`: `{ instaladores, carrinho }`;
  - `POST { numero, acao: 'adicionar' | 'remover' | 'cancelar' | 'gravar', ... }`;
  - `ErroOrcamento` vira 400 com a mensagem.

- [ ] **Step 1: Write failing DB tests.** O Sankhya falso é o mesmo de `tests/orcamento-confirmar.banco.test.ts`: reusar o padrão de `fetch` simulado que esse arquivo usa.
  - adicionar 2 itens e gravar resulta em status ENVIADO, `nunota` preenchido e `conversaId` nulo;
  - instalador com carrinho do WhatsApp (`conversaId` preenchido) é recusado com a mensagem acima;
  - modo de teste com não testador é recusado, e o Sankhya não é chamado;
  - parceiro inativo é recusado;
  - usuário restrito à filial Loja não vê nem usa instalador da Matriz (404 ou lista sem ele);
  - quantidade 0 é recusada.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run test:banco -- tests/orcamento-painel.banco.test.ts tests/orcamento-conversa.banco.test.ts tests/orcamento-confirmar.banco.test.ts`. Expect PASS.
- [ ] **Step 5: Commit** (`feat(orcamento): montar e gravar orcamento pelo painel`)

---

### Task 7: Tela de Estoque — filial, colunas por filial, histórico e "Adicionar ao orçamento"

**Files:**
- Create: `lib/historicoBusca.ts`, `components/estoque/PainelOrcamento.tsx`
- Modify: `components/TelaEstoque.tsx`, `components/config/ConfigErp.tsx` (`TabelaProdutos`)
- Test: `tests/historico-busca.test.ts`

**Interfaces:**
- Consumes: a rota da Task 6.
- Produces:
  - `lembrarBusca(lista: string[], termo: string, max = 8): string[]`: põe o termo aparado no início, sem duplicar (comparação sem diferenciar maiúsculas), corta em `max` e ignora termo vazio.
  - `TabelaProdutos({ produtos, tabelas, filial?, porFilial?, acao? })`:
    - `filial` (um código) troca "Disponível" pela quantidade daquela filial;
    - `porFilial: true` acrescenta uma coluna por filial presente em `estoquePorFilial`;
    - `acao?: (p: ProdutoErp) => React.ReactNode` acrescenta uma última coluna.

- [ ] **Step 1: Write failing test for `lembrarBusca`**: `lembrarBusca(['cabo','tomada'], 'CABO')` vale `['CABO','tomada']`; `lembrarBusca(['a'], '  ')` vale `['a']`; com 9 termos distintos ficam 8.
- [ ] **Step 2: Run; expect FAIL. Implement. Run; expect PASS.**
- [ ] **Step 3: TelaEstoque.**
  - `Selecao` "Filial": "Todas" mais as filiais que aparecem no `estoquePorFilial` do resultado.
  - `porFilial` ligado quando "Todas" e houver mais de 1 filial.
  - Histórico em `localStorage` na chave `futurechat:buscas:<usuarioId>`, mostrado como botões-link abaixo da busca.
  - Com `pode('orcamentos.ver')`, a coluna de ação mostra o botão "+ Orçamento", que abre o `PainelOrcamento` (no desktop, painel à direita com 340 px; no celular, `Modal`).
- [ ] **Step 4: PainelOrcamento.**
  - Seleção do instalador.
  - Itens com quantidade e remover.
  - Campos cliente e telefone.
  - **Gravar no Sankhya**, com `window.confirm` mostrando o resumo.
  - Cancelar orçamento.
  - Erros das rotas aparecem no painel.
  - Ao gravar: "Orçamento nº X gravado", com o link "Abrir PDF" (`/api/arquivos/<id>`, a mesma URL usada em TelaOrcamentos).
- [ ] **Step 5: Verify:** `npx tsc --noEmit` e lint limpos. No navegador, filtro, histórico e abertura do painel; a gravação real depende da permissão no Sankhya.
- [ ] **Step 6: Commit** (`feat(estoque): filial, historico e orcamento pelo painel`)

---

### Task 8: Motor do assistente (Gemini + busca)

**Files:**
- Create: `lib/assistente/gemini.ts`, `lib/assistente/assistente.ts`
- Test: `tests/assistente.test.ts`

**Interfaces:**
- Produces:
  - `type MensagemAssistente = { papel: 'usuario' | 'assistente'; texto: string }`
  - `type RespostaAssistente = { texto: string; produtos: ProdutoErp[]; tabelas: TabelaPreco[]; modo: 'ia' | 'simples' }`
  - `chamarGemini(corpo: object, opcoes: { chave: string; modelo: string; fetchImpl?: typeof fetch }): Promise<any>`.
    - `POST https://generativelanguage.googleapis.com/v1beta/models/<modelo>:generateContent`, com cabeçalho `x-goog-api-key` e timeout de 20 s (`AbortSignal.timeout`).
    - Fora de 2xx: lança `ErroGemini(status)` com mensagem sem a chave.
  - `responderAssistente(historico: MensagemAssistente[], dep: { consultar: (busca: string) => Promise<{ produtos: ProdutoErp[]; tabelas: TabelaPreco[] }>; chave?: string; modelo?: string; fetchImpl?: typeof fetch }): Promise<RespostaAssistente>`.
- Algoritmo de `responderAssistente`:
  1. Sem `chave`: vai para o modo simples.
  2. Monta o corpo:
     - `systemInstruction`: assistente de produtos de uma distribuidora; responde em português, curto; usa SEMPRE `buscar_produtos` para código, nome, estoque ou preço; nunca inventa preço nem quantidade; se nada for achado, diz isso e sugere outro termo.
     - `contents` com as últimas 10 mensagens: `usuario` vira `role:'user'` e `assistente` vira `role:'model'`.
     - `tools: [{ functionDeclarations: [{ name: 'buscar_produtos', description: 'Busca produtos no ERP por código ou parte do nome', parameters: { type: 'OBJECT', properties: { busca: { type: 'STRING' } }, required: ['busca'] } }] }]`.
  3. Até 3 voltas. Se a resposta tem `parts[].functionCall` com nome `buscar_produtos`:
     - chama `consultar(args.busca)`;
     - acumula os produtos, sem repetir código;
     - acrescenta o conteúdo do modelo e `{ role: 'user', parts: [{ functionResponse: { name: 'buscar_produtos', response: { produtos: <lista reduzida: codigo, nome, unidade, estoque, precos, estoquePorFilial> } } }] }`.
     - Senão, junta o texto das `parts`.
  4. Texto final vazio, ou qualquer `ErroGemini` / erro de rede: modo simples.
  5. Modo simples: `consultar(última mensagem do usuário)`. Texto:
     - com produtos: `'Encontrei N produto(s) para "<termo>". (modo simples: IA indisponível)'`;
     - sem produtos: `'Não encontrei produtos para "<termo>". Tente o código ou outra parte do nome. (modo simples: IA indisponível)'`.
  6. Um `ErroErp` vindo de `consultar` não cai no modo simples: devolve `texto = erroAmigavel(e.message)`, sem produtos, `modo: 'ia'` (ou `'simples'` se já estava nele).

- [ ] **Step 1: Write failing tests**, com `fetchImpl` falso devolvendo `Response` JSON:
  - uma chamada de ferramenta seguida de texto: `consultar` é chamado com `'cabo pp'`, `modo === 'ia'`, `texto` é o do modelo e `produtos` tem os da busca;
  - o segundo pedido ao Gemini contém `functionResponse` com os produtos;
  - Gemini 429: modo simples, `consultar` chamado com o texto do usuário e texto com "(modo simples: IA indisponível)";
  - sem chave: o `fetch` não é chamado;
  - 4 chamadas de ferramenta seguidas: só 3 consultas e depois modo simples;
  - a chave não aparece em `ErroGemini.message`, nem na resposta quando o `fetch` lança erro;
  - histórico de 15 mensagens: o corpo enviado tem 10 `contents`.
- [ ] **Step 2: Run; expect FAIL. Implement. Run; expect PASS.**
- [ ] **Step 3: Commit** (`feat(assistente): motor com Gemini e busca no ERP`)

---

### Task 9: Rota do assistente

**Files:**
- Create: `pages/api/assistente.ts`, `lib/assistente/limite.ts`
- Test: `tests/assistente.banco.test.ts`

**Interfaces:**
- Consumes: `responderAssistente` (Task 8), `consultarErp` (`lib/erp/consultar.ts`).
- Produces:
  - `POST /api/assistente { historico: MensagemAssistente[] }` → `RespostaAssistente`. Permissão `produtos.ver`.
  - `permitirPedido(usuarioId: number, agora: number): boolean`: janela de 60 s, 20 pedidos, em memória com `globalThis`.
- Validação (400):
  - `historico` precisa ser um array não vazio com até 30 itens;
  - cada item com `papel` válido e `texto` string;
  - a última mensagem precisa ser do usuário, com 1 a 500 caracteres depois de aparar.
  - Mensagem: `'Mensagem inválida.'` ou `'Mensagem muito longa (máx. 500 caracteres).'`.
- Acima do limite: 429 com `'Muitas perguntas seguidas. Espere um minuto.'`.
- `consultar` = `(b) => consultarErp(empresaDa(ctx), b)` devolvendo `{ produtos, tabelas: config.tabelas }`.
- `chave = process.env.GEMINI_API_KEY`, `modelo = process.env.GEMINI_MODELO || 'gemini-flash-lite-latest'`.

- [ ] **Step 1: Write failing tests**
  - Rota com `GEMINI_API_KEY` vazio no teste e integração REST desligada: devolve 200 com `modo: 'simples'` e o texto amigável do erro de integração desligada.
  - Texto de 501 caracteres: 400.
  - Histórico que termina em `assistente`: 400.
  - Usuário sem `produtos.ver`: 403.
  - Unitário de `permitirPedido`: o 21º pedido em 60 s é recusado, e passa de novo depois de 60 s.
- [ ] **Step 2: Run; expect FAIL. Implement. Run; expect PASS.**
- [ ] **Step 3: Commit** (`feat(assistente): rota com limite e validacao`)

---

### Task 10: Assistente de produtos em Mensagens

**Files:**
- Create: `components/chat/AssistenteProdutos.tsx`
- Modify: `components/chat/TelaMensagens.tsx`

**Interfaces:**
- Consumes: `POST /api/assistente` e `TabelaProdutos` (Task 7).

- [ ] **Step 1: TelaMensagens.**
  - Com `pode('produtos.ver')` e aba ATIVO ou FILA, um item fixo antes da lista: nome "Assistente de produtos", texto "Pergunte por código, nome, estoque ou preço", com avatar na cor `cores.accent`.
  - Selecionado por um estado próprio (`assistenteAberto`), não por `selecionadoId`, para não colidir com ids de conversa.
  - Selecionar uma conversa fecha o assistente, e o contrário também.
- [ ] **Step 2: AssistenteProdutos.**
  - Cabeçalho com botão voltar no celular.
  - Balões: os do usuário à direita, os do assistente à esquerda. Os do assistente mostram o `texto` e, quando há `produtos`, a `TabelaProdutos` compacta abaixo. Nas respostas `modo: 'simples'`, um selo pequeno "modo simples".
  - Campo de texto com Enter para enviar, desabilitado enquanto aguarda, e indicador "digitando…".
  - O histórico fica em `useState`, e o pedido envia as mensagens em `{ papel, texto }`.
  - Erros (400/429/500) aparecem como balão de aviso.
  - Botão "Limpar conversa".
  - Mensagem inicial fixa: "Olá! Me diga o código ou o nome do produto e eu consulto estoque e preço no ERP."
- [ ] **Step 3: Verify:** `npx tsc --noEmit` e lint limpos. No navegador, abrir o assistente, perguntar e ver a resposta (IA ou modo simples, conforme a chave e a cota), no tema escuro e no celular.
- [ ] **Step 4: Commit** (`feat(chat): assistente de produtos em Mensagens`)

---

### Task 11: Documentação e verificação final

**Files:**
- Modify: `docs/ROADMAP.md`

- [ ] **Step 1:** Entrada "Plano 6" no ROADMAP:
  - o que mudou;
  - que só o super admin vê os dados de conexão;
  - que o assistente usa o Gemini gratuito (`GEMINI_API_KEY`, `GEMINI_MODELO`) e envia ao Google só o texto digitado e os dados de produto;
  - que o Plano 7 liga o assistente ao WhatsApp.
- [ ] **Step 2: Run everything:** `npx tsc --noEmit`, `npm run lint`, `npm test` e `npm run test:banco`. Todos com exit 0, e o resumo de cada um lido.
- [ ] **Step 3: Commit** (`docs: plano 6 no roadmap`)
