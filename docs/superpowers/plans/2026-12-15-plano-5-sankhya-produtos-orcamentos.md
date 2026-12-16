# Plano 5 — Sankhya: consulta automática de produtos e orçamentos

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conectar ao Sankhya no formato OAuth da collection do usuário e fazer o bot consultar produtos (preço, estoque por filial) e montar orçamentos gravados no Sankhya, com PDF enviado no WhatsApp e tela de orçamentos no painel.

**Architecture:** `lib/erp/sankhya.ts` ganha um cliente de serviços (`chamarServico`) com sessão OAuth (Basic + X-Token) usado por três operações: leitura de produtos (SQL quando liberado, `CRUDServiceProvider.loadRecords` quando não), checagem de parceiro ativo e inclusão de nota (`CACSP.incluirNota`). O orçamento é um espelho local (`Orcamento`/`OrcamentoItem`) que também guarda o carrinho em `RASCUNHO`. No fluxo, os passos novos `orcamento` e `meus_orcamentos` são conduzidos por um módulo assíncrono (`lib/orcamento/conversa.ts`) chamado por `lib/fluxo/executar.ts`, porque precisam de banco e ERP; o motor síncrono só entrega a conversa a ele.

**Tech Stack:** Next 16 (pages router), Prisma 6 + PostgreSQL, Sankhya gateway (`api.sankhya.com.br`, `mge/service.sbr`), `pdfkit`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-sankhya-produtos-orcamentos-design.md` (inclui "Decisões do Claude após a revisão" e "Decisões do usuário após a revisão").

## Global Constraints

- **Depende do Plano 4** (`docs/superpowers/plans/2026-12-15-plano-4-midia-e-localizacao.md`) já integrado ao branch de trabalho: usa `salvarArquivo`/`lerArquivo` (`lib/arquivos/armazenamento.ts`), `arquivoVisivel` (`lib/arquivos/acesso.ts`), `ConteudoSaida` `{ tipo: 'midia', midia: 'documento', arquivoId, legenda? }` e `enfileirar` com mídia. Antes da Task 1, conferir no ledger do Plano 4 que todas as tasks estão `complete` e criar o branch `plano-5-sankhya` a partir do branch do Plano 4 (ou de `main` depois do merge). Se o Plano 4 não estiver pronto, parar e avisar.
- Credenciais continuam em `IntegracaoErp.credenciais`, cifradas (`token` = X-Token, `clientId`, `clientSecret`); nenhum segredo nem token de acesso em log, resposta de API, mensagem de erro ou tela. Mensagens de erro do Sankhya passam por `trecho()` e nunca incluem cabeçalhos enviados.
- Toda chamada ao Sankhya passa por `chamarErp` (`lib/erp/http.ts`). Gateway fixo `https://api.sankhya.com.br`.
- Texto do instalador só entra em SQL/filtro depois de `limparBusca`/`buscaParaSql` (letras, números e `- . /`). Nos filtros de `loadRecords`, valores vão como parâmetros (`parameter`), nunca concatenados.
- Nenhum dado do ERP para número não autorizado/desativado/sem ativação (já garantido por `receber.ts`) nem para número com `codParc` cujo parceiro esteja inativo/bloqueado no Sankhya.
- Preço do orçamento = regra do Sankhya: `incluirNota` **sem** `VLRUNIT`; PDF e mensagens usam os valores lidos do Sankhya depois da inclusão. Nada de PDF sem `NUNOTA`.
- Modo de teste: ligado → orçamento usa a TOP de teste e só números com `testador = true` acessam o passo de orçamento (os demais recebem o texto de indisponível + vendedor).
- Simulador do fluxo nunca grava nota no Sankhya: o passo de orçamento no simulador responde até o resumo e mostra "(simulação: o orçamento não é gravado no Sankhya)".
- Migrações: `prisma migrate dev --create-only`, revisar (só ADD/CREATE), `prisma migrate deploy`; nunca reset. Com o painel parado durante `prisma generate` (trava de DLL no Windows).
- Testes do Sankhya com `fetch` falso (`vi.stubGlobal('fetch', ...)`), conferindo URL, cabeçalhos e corpo de cada chamada.
- Textos de tela e do bot em português. Ao fim de cada task: `npm test`, `npm run test:banco`, `tsc --noEmit` e eslint verdes (`$env:Path = "C:\Program Files\nodejs;$env:Path";`).
- O Sankhya real nunca foi chamado desta máquina: formatos de `incluirNota`/`loadRecords` seguem a documentação pública do Sankhya (consultar antes de implementar a Task 3 e a Task 7; divergência → seguir a documentação e registrar ruling no ledger). Validação real só pelo usuário, com o modo de teste.

## Review Focus

1. Resposta do Sankhya com `status: '0'` e mensagem em base64 em cada operação (login ok, serviço recusado) → `ErroErp` com a mensagem decodificada; bot avisa indisponível e chama atendente, sem dado parcial.
2. Instalador manda "Confirmar" duas vezes seguidas (ou o webhook reenvia) → uma nota só no Sankhya.
3. `incluirNota` responde erro de rede/timeout depois de talvez ter gravado → nova tentativa procura a nota pela marca `FutureChat #<id>` antes de incluir de novo.
4. Busca com `%`, `'`, `;` ou `--` → limpa antes de SQL e de `loadRecords`; nenhum erro de sintaxe no Sankhya.
5. Número cujo parceiro foi inativado no Sankhya durante o carrinho → no "Confirmar" a checagem bloqueia e nada é gravado.

Os testes de cada item estão nas tasks 2 (itens 1 e 4), 6 (itens 2, 3 e 5) e 9 (item 2, pela conversa).

---

### Task 1: Login OAuth no formato da collection

**Files:**
- Modify: `lib/erp/sankhya.ts`
- Test: `tests/erp-sankhya.test.ts` (novo)

**Interfaces:**
- Produces: em modo `oauth`, `entrar()` chama `POST https://api.sankhya.com.br/authenticate` com `Authorization: Basic base64(clientId:clientSecret)`, `X-Token: <token>`, `Content-Type: application/x-www-form-urlencoded`, corpo `grant_type=client_credentials`. Se a resposta for 400/401 com Basic, tenta **uma vez** o formato antigo (client_id/client_secret no corpo). `Sessao` ganha `xToken?: string`; toda chamada de serviço com sessão OAuth leva `Authorization: Bearer <access_token>` **e** `X-Token`.

- [ ] **Step 1: Testes** (fetch falso):
  - login OAuth → 1ª chamada `/authenticate` com cabeçalho `authorization` = `Basic ` + base64 de `"cid:segredo"`, `x-token` = token, corpo exatamente `grant_type=client_credentials`;
  - consulta seguinte em `/gateway/v1/mge/service.sbr?serviceName=DbExplorerSP.executeQuery` com `authorization: Bearer AT1` e `x-token`;
  - Basic recusado (401) e corpo aceito → 2ª chamada com `client_id`/`client_secret` no corpo, consulta segue;
  - ambos recusados → `ErroErp` cuja mensagem **não** contém o client secret, o token nem `AT1`;
  - `expires_in: 300` → sessão vale 240 s (renova antes).
- [ ] **Step 2: Rodar** `npm test -- erp-sankhya` → FAIL; **implementar**; rodar → PASS.
- [ ] **Step 3: Commit** `feat(erp): login OAuth do Sankhya no formato Basic + X-Token`.

### Task 2: Cliente de serviços e leitura com alternativa automática

**Files:**
- Modify: `lib/erp/sankhya.ts`, `lib/erp/tipos.ts`, `lib/erp/mapear.ts`, `lib/erp/consultar.ts`
- Test: `tests/erp-sankhya.test.ts`, `tests/erp.test.ts`

**Interfaces:**
- Produces:
  - `chamarServico(empresaId: number, config: ConfigErp, cred: CredenciaisErp, servico: string, requestBody: object): Promise<unknown>` — reaproveita/renova a sessão (uma reentrada em sessão vencida, como hoje); `status !== '1'` → `ErroErp` com `mensagemSankhya`; recusa por permissão (mensagem contendo "permiss" / "acesso negado" / "não autorizado", sem diferenciar acentos) → `ErroSemPermissao extends ErroErp`.
  - `TabelaPreco` ganha `codTab?: number` (CODTAB no Sankhya); `ConfigSankhya` ganha `leitura: 'auto' | 'sql' | 'servicos'` (padrão `'auto'`) e `filiais: string[]` (CODEMPs exibidas; vazio = todas as filiais do painel com código numérico).
  - `ProdutoErp` ganha `estoquePorFilial: { codigo: string; nome: string; quantidade: number }[]` (vazio quando o ERP não detalha; REST continua vazio).
  - SQL: colunas `ESTOQUE_<CODEMP>` viram `estoquePorFilial` (nome pela `Filial` com aquele `codigo`, senão "Empresa <CODEMP>"); `ESTOQUE` continua total (se faltar, soma das filiais). `SQL_SANKHYA_PADRAO` passa a trazer `ESTOQUE_1` como exemplo comentado.
  - Serviços: `consultarSankhyaServicos(...)` com `CRUDServiceProvider.loadRecords` em `Produto` (ATIVO = 'S' e CODPROD = busca numérica ou DESCRPROD LIKE, até `maxResultados`), `Estoque` (soma ESTOQUE − RESERVADO por CODEMP dos produtos achados, filtrado por `filiais`) e preço (`TabelaPreco`/`Excecao`: maior NUTAB com DTVIGOR ≤ hoje por `codTab`, depois VLRVENDA). Tabela sem `codTab` → preço `null`.
  - `consultarSankhya` em `leitura: 'auto'`: tenta SQL; `ErroSemPermissao` → guarda por 1 h que a empresa usa serviços e consulta por serviços.
  - `textoProdutos` mostra, por produto, o preço com o rótulo "Preço de referência (<tabela>)" e, quando houver `estoquePorFilial`, uma linha por filial (`Matriz: 42 RL`) e "Total disponível".

- [ ] **Step 1: Testes:** `chamarServico` com `status: '0'` e `statusMessage` base64 → `ErroErp` com o texto decodificado; mensagem de permissão → `ErroSemPermissao`; modo `auto` com SQL recusado por permissão → 2ª rodada usa `loadRecords` (conferir `serviceName` e que o filtro leva a busca como parâmetro, não concatenada); busca `"cabo%' ; --"` chega limpa (`CABO`) ao SQL e ao filtro; `mapearSankhya` com `ESTOQUE_1`, `ESTOQUE_2` → `estoquePorFilial` com nomes das filiais; `textoProdutos` com filiais (texto exato).
- [ ] **Step 2: Rodar** → FAIL; **implementar**; rodar → PASS (inclui os testes antigos de `tests/erp.test.ts`, ajustando só os que mudam pelo novo rótulo de preço).
- [ ] **Step 3: Commit** `feat(erp): servicos do Sankhya, estoque por filial e leitura sem SQL`.

### Task 3: Diagnóstico no "Testar" e parâmetros do orçamento

**Files:**
- Modify: `lib/erp/tipos.ts`, `lib/erp/mapear.ts` (`lerConfig`), `pages/api/integracoes/erp/testar.ts`, `pages/api/integracoes/erp/index.ts`, `components/config/ConfigErp.tsx`, `prisma/schema.prisma` (+ migração), `pages/api/usuarios/*`, `components/config/ConfigUsuarios.tsx`, `lib/autorizados.ts`/`lib/autorizadosApi.ts`, `components/config/ConfigAutorizados.tsx`
- Test: `tests/erp.test.ts`, `tests/erp-sankhya.test.ts`, `tests/autorizados.banco.test.ts`

**Interfaces:**
- Produces:
  - `ConfigSankhya.orcamento: { topOrcamento: number | null; topTeste: number | null; modoTeste: boolean; tipoNegociacao: number | null; natureza: number | null; centroResultado: number | null; validadeDias: number; empresaPadrao: number | null }` (padrão `validadeDias: 7`, `modoTeste: true`, resto null). `lerConfig` valida inteiros positivos.
  - Prisma: `Usuario.codVendSankhya Int?`; `NumeroAutorizado.testador Boolean @default(false)`.
  - `diagnosticarSankhya(empresaId, config, cred): Promise<{ login: Item; sql: Item; servicos: Item; orcamento: Item }>` com `Item = { ok: boolean; mensagem: string }`: login; uma consulta SQL mínima (`SELECT 1 FROM DUAL` em Oracle; se falhar por sintaxe, `SELECT 1`); um `loadRecords` em `Produto` com 1 registro; orçamento = TOP do modo atual preenchida + empresa padrão ou filiais com código (sem chamar o Sankhya para incluir nada).
  - `POST /api/integracoes/erp/testar` (Sankhya) devolve também `diagnostico`; a tela mostra 4 linhas com ✓/✗ e mensagem.
  - Tela Integração ERP (Sankhya): campo "Código no Sankhya (CODTAB)" por tabela; "Leitura" (Automática / Só SQL / Só serviços); "Filiais exibidas" (marcar filiais do painel); seção **Orçamentos** com os campos acima e o interruptor "Modo de teste" com explicação ("orçamentos vão para a TOP de teste e só números marcados como testador podem usar").
  - Usuários: campo "Código de vendedor no Sankhya (CODVEND)". Números autorizados: caixa "Testador de orçamento".

- [ ] **Step 1: Testes:** `lerConfig` com orçamento ausente → padrões; valores negativos/texto → null; `diagnosticarSankhya` com fetch falso: login ok + SQL recusado por permissão + serviços ok → `{ login.ok: true, sql.ok: false, servicos.ok: true }` e mensagem do SQL citando permissão; nenhum `incluirNota` chamado; números autorizados salvam/devolvem `testador`.
- [ ] **Step 2: Rodar** → FAIL; **migração** (`--create-only`, conferir só ADD COLUMN, `deploy`, `generate` com o painel parado); **implementar**; rodar → PASS.
- [ ] **Step 3: Verificar no navegador** (`preview_start painel`): tela Integração ERP mostra os novos campos e salva; "Testar" sem credenciais mostra o erro de login nas 4 linhas sem quebrar; campo CODVEND em Usuários e "Testador" em Números autorizados salvam.
- [ ] **Step 4: Commit** `feat(erp): diagnostico do Sankhya e parametros de orcamento`.

### Task 4: Parceiro ativo no Sankhya

**Files:**
- Create: `lib/erp/parceiro.ts`
- Modify: `lib/fluxo/executar.ts`
- Test: `tests/erp-sankhya.test.ts`, `tests/erp-fluxo.banco.test.ts`

**Interfaces:**
- Produces:
  - `situacaoParceiro(empresaId: number, codParc: number): Promise<'ativo' | 'inativo' | 'desconhecido'>` — `loadRecords` em `Parceiro` (CODPARC, ATIVO, BLOQUEAR); `ATIVO !== 'S'` ou `BLOQUEAR === 'S'` ou não encontrado → `inativo`; ERP fora/integração desligada/REST → `desconhecido`. Cache de 10 min por empresa+codParc (só `ativo`/`inativo`).
  - `executarFluxo`: antes de devolver qualquer saída que contenha dado do ERP (resultado de consulta, passos de orçamento), se o número tem `codParc` e `situacaoParceiro` = `inativo` → envia `TEXTOS_ACESSO.negado` (texto fixo já existente), transfere ao departamento padrão com a nota interna "Parceiro inativo/bloqueado no Sankhya", e nada do ERP sai. `desconhecido` segue o comportamento atual de ERP indisponível na consulta (avisa e chama atendente).
  - `autorizado` passado a `executarFluxo` ganha `id`, `codParc`, `testador`, `filialId`.

- [ ] **Step 1: Testes:** `situacaoParceiro` ativo/inativo/bloqueado/não encontrado/erro; cache (2ª chamada sem fetch); banco: número com `codParc` inativo pede consulta → só a mensagem fixa, conversa em FILA, nenhuma saída com nome de produto; sem `codParc` → consulta funciona como hoje.
- [ ] **Step 2: Rodar** → FAIL; **implementar**; rodar → PASS.
- [ ] **Step 3: Commit** `feat(erp): bloqueia parceiro inativo no Sankhya`.

### Task 5: Modelos de orçamento e carrinho

**Files:**
- Modify: `prisma/schema.prisma` (+ migração), `lib/permissoes.ts`
- Create: `lib/orcamento/carrinho.ts`
- Test: `tests/orcamento-carrinho.banco.test.ts`

**Interfaces:**
- Produces:
  - `enum StatusOrcamento { RASCUNHO ENVIANDO ENVIADO ERRO CONVERTIDO EXPIRADO CANCELADO }`
  - `Orcamento { id, empresaId, numeroAutorizadoId Int?, conversaId Int?, codParc Int?, codEmp Int?, nunota Int? @unique-por-empresa (@@unique([empresaId, nunota])), teste Boolean @default(false), clienteNome String?, clienteTelefone String?, status StatusOrcamento @default(RASCUNHO), totalProdutos Decimal?, totalNota Decimal?, validoAte DateTime?, erro String?, arquivoId Int? (PDF), criadoEm, enviadoEm DateTime?, atualizadoEm @updatedAt }` com relações (Empresa cascade; NumeroAutorizado, Conversa e Arquivo SetNull) e `itens OrcamentoItem[]`.
  - `OrcamentoItem { id, orcamentoId (cascade), codProd Int, descricao String, unidade String?, quantidade Decimal, precoUnitario Decimal?, total Decimal?, ordem Int }`
  - Permissão `'orcamentos.ver': { grupo: 'Atendimento', nome: 'Ver orçamentos do WhatsApp' }` (incluída nos perfis Administrador e Supervisor do seed/padrões, como as outras).
  - `carrinhoAberto(empresaId, numeroAutorizadoId): Promise<Orcamento & { itens } | null>` (RASCUNHO mais recente); `abrirCarrinho(...)`; `adicionarItem(orcamentoId, item: { codProd; descricao; unidade; quantidade })` (mesmo produto soma quantidade; máximo 30 itens → erro "Limite de 30 itens por orçamento."); `removerItem`; `cancelarCarrinho` (status CANCELADO).
  - `arquivoVisivel` (Plano 4) passa a aceitar arquivo ligado a `Orcamento` para quem tem `orcamentos.ver` na mesma empresa.

- [ ] **Step 1: Testes:** carrinho aberto/reaberto; somar quantidade do mesmo produto; limite 30; cancelar; quantidade ≤ 0 → erro "Quantidade inválida."; `arquivoVisivel` de PDF de orçamento: com `orcamentos.ver` → ok, sem → 404, outra empresa → 404.
- [ ] **Step 2: Rodar** → FAIL; **migração** e **implementação**; rodar → PASS.
- [ ] **Step 3: Commit** `feat(orcamento): modelos e carrinho`.

### Task 6: Inclusão no Sankhya com idempotência

**Files:**
- Create: `lib/erp/orcamentoSankhya.ts`, `lib/orcamento/confirmar.ts`
- Test: `tests/erp-sankhya.test.ts`, `tests/orcamento-confirmar.banco.test.ts`

**Interfaces:**
- Produces:
  - `incluirNotaOrcamento(empresaId, config, cred, d: { codParc: number; codEmp: number; codVend: number | null; top: number; tipoNegociacao: number | null; natureza: number | null; centroResultado: number | null; observacao: string; itens: { codProd: number; quantidade: number; unidade: string | null }[] }): Promise<{ nunota: number }>` — `CACSP.incluirNota`, cabeçalho com NUNOTA vazio, CODPARC, CODEMP, CODTIPOPER, TIPMOV `P`, CODTIPVENDA, CODNAT, CODCENCUS, CODVEND (se houver), DTNEG hoje, OBSERVACAO; itens com CODPROD, QTDNEG, CODVOL, sem VLRUNIT. **Conferir na documentação do Sankhya o formato exato (`nota.cabecalho`/`itens.item` com `$`) antes de implementar.**
  - `lerTotaisNota(empresaId, config, cred, nunota): Promise<{ totalProdutos: number; totalNota: number; itens: { codProd: number; precoUnitario: number; total: number }[] }>` — `loadRecords` em `CabecalhoNota` (VLRNOTA) e `ItemNota` (VLRUNIT, VLRTOT).
  - `procurarNotaPorMarca(empresaId, config, cred, marca: string): Promise<number | null>` — `loadRecords` em `CabecalhoNota` com `OBSERVACAO LIKE '%<marca>%'` por parâmetro, DTNEG ≥ ontem.
  - `confirmarOrcamento(orcamentoId: number, agora: Date): Promise<Orcamento>` — reserva RASCUNHO/ERRO → ENVIANDO com `updateMany` (count 0 → devolve o orçamento atual sem chamar o Sankhya); valida itens ≥ 1, `codParc`, `situacaoParceiro` ≠ inativo, TOP do modo (teste/real) e CODEMP (filial do número com código numérico, senão `empresaPadrao`); marca `FutureChat #<id>` na observação; se o orçamento já teve tentativa (`erro` preenchido), chama `procurarNotaPorMarca` antes de incluir; grava `nunota`, `teste`, totais e preços dos itens, `validoAte = agora + validadeDias`, status ENVIADO; qualquer falha → status ERRO com `erro` (mensagem sem segredo) e relança `ErroErp`.

- [ ] **Step 1: Testes:**
  - sankhya: corpo do `incluirNota` sem `VLRUNIT` em nenhum item, com CODTIPOPER da TOP de teste quando `modoTeste`; resposta com `pk.NUNOTA.$` → `nunota`; `status '0'` → `ErroErp`;
  - banco: confirmar → ENVIADO com nunota e totais do `loadRecords`; **duas chamadas simultâneas** (`Promise.all`) → `incluirNota` chamado 1 vez; 1ª tentativa com timeout depois de gravar (fetch falso grava e lança) → ERRO; 2ª tentativa acha a nota pela marca e **não** inclui de novo; parceiro inativo na hora → ERRO "Parceiro inativo ou bloqueado no Sankhya." sem `incluirNota`; sem TOP configurada → ERRO "Configure a TOP de orçamento em Integração ERP.".
- [ ] **Step 2: Rodar** → FAIL; **implementar**; rodar → PASS.
- [ ] **Step 3: Commit** `feat(orcamento): inclusao no Sankhya com idempotencia`.

### Task 7: PDF do orçamento

**Files:**
- Modify: `package.json` (`pdfkit`, `@types/pdfkit`)
- Create: `lib/orcamento/pdf.ts`
- Test: `tests/orcamento-pdf.test.ts`

**Interfaces:**
- Produces: `gerarPdfOrcamento(d: { empresa: { nome: string; cnpj: string }; filial: { nome: string; endereco?: string | null; telefone?: string | null } | null; nunota: number; teste: boolean; data: Date; validoAte: Date; instalador: string; clienteNome: string; clienteTelefone?: string | null; itens: { codProd: number; descricao: string; unidade: string | null; quantidade: number; precoUnitario: number; total: number }[]; totalNota: number }, opcoes?: { comprimir?: boolean }): Promise<Buffer>` — A4, título "Orçamento nº <NUNOTA>", "ORÇAMENTO DE TESTE — não vale como proposta" em destaque quando `teste`, tabela de itens (código, descrição, unidade, qtd, unitário, total) com quebra de página, total da nota, validade, rodapé "Preços e disponibilidade sujeitos a confirmação." Logo: se existir `public/icons/icone.png`, no cabeçalho.
- Nome do arquivo salvo: `orcamento-<NUNOTA>.pdf`.

- [ ] **Step 1: Testes** (com `comprimir: false` para ler o texto): começa com `%PDF`; contém "Orçamento nº 12345", o nome do cliente, "R$ 1.234,50", "sujeitos a confirmação"; com `teste: true` contém "ORÇAMENTO DE TESTE"; 60 itens → mais de uma página (`/Type /Page` ≥ 2).
- [ ] **Step 2: Rodar** → FAIL; **instalar e implementar**; rodar → PASS.
- [ ] **Step 3: Commit** `feat(orcamento): PDF do orcamento`.

### Task 8: Consulta de produto no bot com lista e detalhe

**Files:**
- Modify: `lib/fluxo/tipos.ts`, `lib/fluxo/motor.ts`, `lib/fluxo/executar.ts`, `lib/fluxo/validar.ts`, `components/config/fluxo/EditorPasso.tsx`
- Test: `tests/fluxo-motor.test.ts`, `tests/fluxo-consulta.test.ts`, `tests/erp-fluxo.banco.test.ts`

**Interfaces:**
- Produces:
  - `PassoConsultaProduto` ganha `orcamento?: string | null` (id do passo `orcamento` para "Adicionar ao orçamento").
  - Conversa no passo (estado guardado em `EstadoFluxo.consulta?: { produtos: { codigo; nome; unidade }[]; escolhido?: string }`):

    | Situação | Bot responde | Espera |
    |---|---|---|
    | 0 resultados | texto atual de não encontrado | outro texto |
    | 1 resultado | detalhe (`textoProdutos` de 1) + opções | opção |
    | 2–10 resultados | lista numerada `1. 10234 - Cabo ...` + "Responda com o número ou faça outra busca." | número ou nova busca |
    | detalhe | opções: `1. Adicionar ao orçamento` (só se `orcamento` definido), `2. Nova consulta`, `3. Menu` → `3` segue `proximo` | opção |

  - "Adicionar ao orçamento" → vai para o passo `orcamento` com `variaveis.produtoEscolhido = <codigo>` (o passo de orçamento pergunta a quantidade desse item).
  - `AcaoFluxo` `consultar` continua; `continuarAposConsulta` recebe `ResultadoConsultaFluxo` com `produtos` (para montar a lista) além do texto.

- [ ] **Step 1: Testes** (motor puro): 1 resultado → detalhe + opções; 3 resultados → lista; escolher `2` → detalhe do 2º; `9` com 3 itens → inválida (repete lista); texto novo na lista → nova consulta; detalhe `1` sem `orcamento` → inválida; `3` → próximo passo; banco: fluxo publicado com consulta → saídas na ordem.
- [ ] **Step 2: Rodar** → FAIL; **implementar** (validação: `orcamento` deve apontar para passo do tipo `orcamento`); rodar → PASS.
- [ ] **Step 3: Commit** `feat(fluxo): consulta de produto com lista e detalhe`.

### Task 9: Passos `orcamento` e `meus_orcamentos`

**Files:**
- Create: `lib/orcamento/conversa.ts`
- Modify: `lib/fluxo/tipos.ts`, `lib/fluxo/motor.ts`, `lib/fluxo/executar.ts`, `lib/fluxo/validar.ts`, `lib/fluxo/modelo.ts`, `components/config/fluxo/EditorPasso.tsx`, `components/config/fluxo/ListaPassos.tsx`, `components/config/fluxo/Simulador.tsx`, `lib/fluxo/api.ts`
- Test: `tests/orcamento-conversa.banco.test.ts`, `tests/fluxo-validar.test.ts`

**Interfaces:**
- Produces:
  - `PassoOrcamento = PassoBase & { tipo: 'orcamento'; tabela: string; proximo: string | null }`; `PassoMeusOrcamentos = PassoBase & { tipo: 'meus_orcamentos'; proximo: string | null }`. `TIPOS_PASSO` inclui os dois. Motor: ao chegar num deles devolve `acao: { tipo: 'orcamento', passo: id }` e fica parado no passo; mensagens seguintes nesse passo também devolvem essa ação (o motor não interpreta). "menu" continua voltando ao início.
  - `conduzirOrcamento(p: { conversaId; empresaId; autorizado: { id; nome; codParc; testador; filialId; vendedorId }; passo: PassoOrcamento | PassoMeusOrcamentos; texto?: string; variaveis: Record<string,string>; subestado?: string; agora: Date; simulacao?: boolean }): Promise<{ saidas: (string | { documentoArquivoId: number; legenda: string })[]; subestado?: string; fim?: 'proximo' | 'menu' | { transferir: string /* nota interna */ } }>`, guardando `subestado` em `EstadoFluxo.orcamento`.
  - Subestados do `orcamento`: `buscar` → (lista/escolha como na Task 8) → `quantidade` (aceita `10`, `2,5`; inválida repete) → `mais` (`1. Adicionar outro  2. Finalizar  3. Ver itens  4. Cancelar`; avisa "acima do estoque disponível (N)" sem bloquear) → `cliente_nome` (obrigatório) → `cliente_telefone` ("pular" aceita) → `resumo` (itens e quantidades, "Os preços são calculados pela sua tabela no Sankhya ao confirmar.", `1. Confirmar  2. Voltar aos itens  3. Cancelar`) → confirmar: `confirmarOrcamento` → gera PDF (Task 7), `salvarArquivo` com `enviadoPorId: null`, liga `Orcamento.arquivoId`, saídas: totais ("Total: R$ ...") + documento com legenda "Orçamento nº <NUNOTA> válido até <dd/mm>. Encaminhe ao seu cliente." → `fim: 'proximo'`.
  - Entrada no passo com carrinho RASCUNHO existente → "Você tem um orçamento em aberto com N itens. 1. Continuar  2. Começar outro".
  - Bloqueios na entrada: número sem `codParc` → "Para montar orçamento, seu cadastro precisa estar ligado ao Sankhya. Vou chamar seu vendedor." + `fim: { transferir }`; modo de teste e número não testador → "Orçamentos pelo WhatsApp ainda não estão liberados. Vou chamar seu vendedor." + transferir; erro do Sankhya ao confirmar → "Não consegui gravar o orçamento agora. Vou chamar seu vendedor." + transferir com nota "Orçamento #<id> com erro: <erro>".
  - `meus_orcamentos`: últimos 5 ENVIADO do número (nº, data, total, validade) → escolher número → `1. Reenviar PDF  2. Quero fechar pedido  3. Menu`; fechar pedido → transferir com nota "Instalador quer fechar o orçamento nº <NUNOTA>".
  - `executarFluxo` envia saídas de texto com `enfileirar` texto e documentos com `enfileirar` `{ tipo: 'midia', midia: 'documento', arquivoId, legenda }`, na ordem.
  - Simulador: `simulacao: true` → nunca chama `confirmarOrcamento`; no confirmar responde "(simulação: o orçamento não é gravado no Sankhya)" e segue `proximo`.
  - Modelo padrão (`lib/fluxo/modelo.ts`): a opção "Fazer orçamento" do menu passa a apontar para um passo `orcamento`; nova opção "Meus orçamentos".

- [ ] **Step 1: Testes** (banco, Sankhya falso): caminho feliz completo até o documento enfileirado com `midia: 'documento'` e legenda com NUNOTA; quantidade `abc` → repete; "Confirmar" enviado 2 vezes seguidas → 1 `incluirNota` (Review Focus 2); sem `codParc` → transferência; modo teste + não testador → transferência; erro do Sankhya → ERRO + transferência com nota; carrinho em aberto retomado em outra conversa; `meus_orcamentos` reenviar → documento enfileirado com o mesmo `arquivoId`; simulação não chama `incluirNota`; `validarDefinicao` aceita os passos novos e recusa `tabela` inexistente.
- [ ] **Step 2: Rodar** → FAIL; **implementar**; rodar → PASS.
- [ ] **Step 3: Commit** `feat(fluxo): orcamento e meus orcamentos pelo WhatsApp`.

### Task 10: Tela de orçamentos

**Files:**
- Create: `pages/api/orcamentos/index.ts`, `pages/api/orcamentos/[id].ts`, `components/TelaOrcamentos.tsx`
- Modify: `pages/index.tsx` (menu lateral, permissão `orcamentos.ver`), `components/Icones.tsx`
- Test: `tests/orcamentos.banco.test.ts`

**Interfaces:**
- Produces:
  - `GET /api/orcamentos?status=&instalador=&de=&ate=&pagina=` (permissão `orcamentos.ver`, só da empresa e das filiais visíveis ao usuário pelo `filtroFiliais`): `{ itens: { id, nunota, status, teste, instalador, clienteNome, totalNota, criadoEm, validoAte }[], total }`, 30 por página, mais recentes primeiro; RASCUNHO fora por padrão.
  - `GET /api/orcamentos/[id]`: cabeçalho + itens + `arquivo` (`ArquivoResumo` do PDF) + `erro`; outra empresa → 404.
  - Tela: filtros (status, instalador, período), tabela, detalhe lateral com itens e botão "Abrir PDF" (`/api/arquivos/<id>`), selo "TESTE" nos de teste e lista "NUNOTAs de teste" para o TI limpar no Sankhya.

- [ ] **Step 1: Testes:** filtros por status/período; outra empresa → 404; operador sem `orcamentos.ver` → 403; usuário com filial restrita não vê orçamento de número de outra filial.
- [ ] **Step 2: Rodar** → FAIL; **implementar**; rodar → PASS.
- [ ] **Step 3: Verificar no navegador:** criar 2 orçamentos de teste direto no banco (um com PDF gerado por `gerarPdfOrcamento`), abrir a tela, filtrar, abrir o PDF; tema claro/escuro e celular. Apagar os dados de teste depois (linhas + arquivos).
- [ ] **Step 4: Commit** `feat(orcamento): tela de orcamentos`.

### Task 11: Documentação e verificação final

**Files:**
- Modify: `docs/ROADMAP.md`, `.env.example` (nada novo esperado; só conferir)

- [ ] **Step 1: ROADMAP:** marcar entregue "Sankhya OAuth (Basic + X-Token), leitura com alternativa sem SQL, estoque por filial, parceiro inativo bloqueado, orçamento no Sankhya com PDF, Meus orçamentos, tela de orçamentos, modo de teste"; registrar que o formato de `incluirNota`/`loadRecords` foi feito pela documentação e precisa ser validado com o modo de teste antes de liberar; passo a passo curto para o usuário: cadastrar credenciais → Testar → preencher TOP de teste → marcar um número como testador → fazer um orçamento pelo WhatsApp → conferir a nota no Sankhya → preencher a TOP real e desligar o modo de teste.
- [ ] **Step 2: Simulador no navegador:** fluxo com consulta e orçamento; conferir lista, detalhe, carrinho, resumo e a mensagem de simulação; console sem erros.
- [ ] **Step 3: Suite completa** verde.
- [ ] **Step 4: Commit** `docs: integracao Sankhya de produtos e orcamentos`.
