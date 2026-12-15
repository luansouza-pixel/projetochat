# Plano 1 — Canal WhatsApp (360dialog) + Controle de acesso — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O número de WhatsApp dedicado passa a receber e enviar mensagens de verdade pela 360dialog. Só números autorizados são atendidos (ativados por código entregue pelo vendedor), o restante recebe uma recusa fixa. Os autorizados caem na fila de Vendas do painel, e as respostas do vendedor saem pelo WhatsApp.

**Architecture:** Webhook público `/api/webhooks/whatsapp/[token]` → parser do formato Cloud API → `receberMensagem` (idempotente pelo wamid) → decisão de acesso pura (`decidirAcesso`) → efeitos no banco + fila de saída. A fila de saída reaproveita a tabela `Mensagem` (status `PENDENTE` → `ENVIANDO` → `ENVIADA`/`ERRO`) e é processada por um intervalo iniciado em `instrumentation.ts` e logo após cada enfileiramento. As credenciais do canal ficam cifradas com AES-256-GCM.

**Tech Stack:** Next.js 16 (pages router), Prisma 6 + PostgreSQL, Vitest (novo), API Cloud da 360dialog (`https://waba-v2.360dialog.io`).

**Spec:** `docs/superpowers/specs/2026-12-12-whatsapp-sankhya-orcamentos-design.md` (§5.2, §5.3, §5.9; etapas 1 e 3 da §6). Os planos seguintes vão cobrir a consulta ao Sankhya, os orçamentos, a transferência ao vendedor responsável, o BI e o editor de fluxo. Também ficam para os próximos planos o bloqueio de parceiros inativos no Sankhya e o limite diário de consultas (os dois dependem do Sankhya), as mensagens interativas (listas e botões) e os templates.

## Mudança em relação ao design (aguarda o OK do usuário)

O design previa um **código enviado pelo próprio WhatsApp** e uma reconfirmação a cada 90 dias. Esse código não prova nada além do que a própria mensagem já prova, porque chega no mesmo aparelho que está escrevendo. Este plano usa um **código de ativação gerado no cadastro**. O painel mostra o código uma única vez ao vendedor, que o passa ao instalador por fora (pessoalmente ou por telefone). A primeira mensagem do instalador precisa conter esse código. Isso protege contra número digitado errado e contra número reciclado pela operadora, que são os riscos reais. Depois de ativado, o acesso vale até ser desativado. Uma opção por empresa (`exigirCodigoAtivacao`) permite desligar o código. Números importados por planilha entram já ativados.

## Global Constraints

- Ler `node_modules/next/dist/docs/` antes de escrever código Next (AGENTS.md); `instrumentation.ts`: ver `02-pages/.../instrumentation`.
- Node/npm fora do PATH: todo comando começa com `$env:Path = "C:\Program Files\nodejs;$env:Path";`.
- Git não está instalado nesta máquina: os passos de commit só se aplicam depois que o Git for instalado. Até lá, pule-os e anote o que seria commitado.
- Multiempresa: toda consulta nova filtra por `empresaId`; rotas do painel usam `rota()` de `lib/api.ts`; o webhook é a única rota sem sessão.
- Credenciais nunca voltam ao front (padrão `canalPublico`).
- Telefones são armazenados só com dígitos, com DDI (`55...`).
- Textos ao usuário em português, exatamente como em `lib/acesso/textos.ts` (Task 6).
- Nenhum dado de negócio é enviado a um número não autorizado ou desativado.

## Review Focus

1. **Nono dígito brasileiro:** o WhatsApp pode entregar `551188887777` para um número cadastrado como `5511988887777`. Os dois precisam casar (Task 2: `chaveTelefone`; teste em Task 7).
2. **Webhook repetido:** a 360dialog reenvia o mesmo evento. O mesmo wamid não pode gravar duas mensagens nem consumir duas tentativas de código (Task 7).
3. **Dois processadores da fila ao mesmo tempo** (HMR em dev, duas instâncias): uma mensagem nunca pode ser enviada duas vezes, e uma mensagem presa em `ENVIANDO` por queda volta para a fila (Task 5).
4. **Instalador manda áudio, foto ou figurinha antes de ativar:** nada quebra e ele recebe o pedido de código (Task 4 parser; Task 6 decisão).
5. **Vendedor responde depois de 24h sem mensagem do cliente:** a mensagem vira `ERRO` com motivo claro, sem retentativas inúteis (Task 5).

---

### Task 0: Infra de testes

**Files:**
- Create: `vitest.config.mts`, `scripts/testar-banco.mjs`, `tests/banco.ts`
- Modify: `package.json` (scripts `test`, `test:banco`), `.env.example`

**Interfaces:**
- Produces: `npm test` (unitários, sem banco); `npm run test:banco` (testes `*.banco.test.ts` contra `DATABASE_URL_TESTE`); `limparBanco(): Promise<void>` em `tests/banco.ts` (a Task 3 acrescenta `criarEmpresaTeste`).

- [ ] **Step 1:** Instalar: `npm install -D vitest@3` (ambiente `node`; não precisa de jsdom neste plano).
- [ ] **Step 2:** `vitest.config.mts`: `test.environment = 'node'`. Quando `process.env.TESTE_BANCO === '1'`, use `include: ['tests/**/*.banco.test.ts']` e `fileParallelism: false`. Caso contrário, use `include: ['tests/**/*.test.ts']` e `exclude: ['tests/**/*.banco.test.ts']`.
- [ ] **Step 3:** Scripts: `"test": "vitest run"` e `"test:banco": "node scripts/testar-banco.mjs"`. O `testar-banco.mjs` faz o seguinte:
  - carrega o `.env` com `process.loadEnvFile()`;
  - para com uma mensagem clara se `DATABASE_URL_TESTE` estiver ausente;
  - monta o ambiente `{ ...process.env, DATABASE_URL: DATABASE_URL_TESTE, TESTE_BANCO: '1' }`;
  - roda com `spawnSync`, herdando a saída: `node node_modules/prisma/build/index.js migrate reset --force --skip-seed` e depois `node node_modules/vitest/vitest.mjs run ...process.argv.slice(2)`;
  - sai com o código de saída do vitest.
- [ ] **Step 4:** `.env.example`: `DATABASE_URL_TESTE="postgresql://postgres:local@localhost:5433/futurechat_teste"` e `CHAVE_MESTRA=` com o comentário `# 32 bytes em base64: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Gere uma chave para o `.env` local.
- [ ] **Step 5:** `tests/banco.ts`: `limparBanco` faz `TRUNCATE "Empresa" RESTART IDENTITY CASCADE` (a cascata limpa o resto).
- [ ] **Step 6:** Teste fumaça `tests/fumaca.test.ts` (`expect(1).toBe(1)`); rodar `npm test`. Esperado: 1 passed.
- [ ] **Step 7:** Commit `test: vitest e banco de teste`.

### Task 1: Cifra das credenciais

**Files:**
- Create: `lib/cripto.ts`, `tests/cripto.test.ts`
- Modify: `lib/canais.ts`

**Interfaces:**
- Produces: `cifrar(texto: string): string` (formato `enc:v1:<iv b64>:<tag b64>:<dados b64>`), `decifrar(valor: string): string` (sem o prefixo `enc:v1:` devolve o valor como veio, legado), `hmac(texto: string): string` (HMAC-SHA256 hex com a chave mestra), `credenciaisDoCanal(credenciais: unknown): Record<string, string>` em `lib/canais.ts` (decifra cada valor).

- [ ] **Step 1: Testes** em `tests/cripto.test.ts` (definir `process.env.CHAVE_MESTRA` no topo com 32 bytes aleatórios em base64):
  - `cifrar('abc')` começa com `enc:v1:` e `decifrar(cifrar('abc')) === 'abc'`;
  - duas cifras do mesmo texto são diferentes;
  - `decifrar('texto-legado') === 'texto-legado'`;
  - adulterar um caractere dos dados → `decifrar` lança erro;
  - sem `CHAVE_MESTRA` (ou com tamanho diferente de 32 bytes) → `cifrar` lança `Error('CHAVE_MESTRA ausente ou inválida no .env')`;
  - `mesclarCredenciais({}, { apiKey: 'x' }).apiKey` começa com `enc:v1:` e `credenciaisDoCanal(...)` devolve `{ apiKey: 'x' }`.
- [ ] **Step 2:** `npm test -- cripto` → FAIL (módulo inexistente).
- [ ] **Step 3:** Implementar com `aes-256-gcm` e IV de 12 bytes do `crypto`; `mesclarCredenciais` passa a cifrar os valores novos (os vazios continuam mantendo o que estava salvo).
- [ ] **Step 4:** `npm test -- cripto` → PASS.
- [ ] **Step 5:** Commit `feat: credenciais do canal cifradas`.

### Task 2: Telefones

**Files:**
- Create: `lib/telefone.ts`, `tests/telefone.test.ts`

**Interfaces:**
- Produces: `normalizarTelefone(entrada: string): string | null` (só dígitos; com 10 ou 11 dígitos acrescenta `55`; aceita 12–13 dígitos começando com `55`, ou 8–15 dígitos de outro DDI; o resto → `null`); `chaveTelefone(telefone: string): string` (número BR celular com 13 dígitos e `9` na 5ª posição → remove esse `9`; qualquer outro → igual).

- [ ] **Step 1: Testes:**
  - `normalizarTelefone('(11) 98888-7777') === '5511988887777'`;
  - `normalizarTelefone('+55 11 98888-7777') === '5511988887777'`;
  - `normalizarTelefone('123') === null`;
  - `chaveTelefone('5511988887777') === '551188887777'`;
  - `chaveTelefone('551188887777') === '551188887777'`;
  - `chaveTelefone('551133334444') === '551133334444'` (fixo, não mexe);
  - `chaveTelefone('14155550100') === '14155550100'`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** Rodar → PASS. **Step 5:** Commit `feat: normalização de telefone`.

### Task 3: Modelo de dados

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261212000000_acesso_whatsapp/migration.sql` (gerada)

**Interfaces:**
- Produces (Prisma):
  - `enum TipoAutorizado { INSTALADOR CLIENTE }`
  - `model NumeroAutorizado { id, empresaId, telefone String, telefoneChave String, nome String, tipo TipoAutorizado @default(INSTALADOR), codParc Int?, vendedorId Int? (→ Usuario, SetNull), filialId Int? (→ Filial, SetNull), observacao String?, ativo Boolean @default(true), ativadoEm DateTime?, codigoHash String?, codigoExpiraEm DateTime?, tentativasCodigo Int @default(0), criadoEm, atualizadoEm @updatedAt; @@unique([empresaId, telefoneChave]) }`
  - `model ConfigBot { id, empresaId Int @unique, exigirCodigoAtivacao Boolean @default(true), diasValidadeCodigo Int @default(7), departamentoPadraoId Int? (→ Departamento, SetNull) }`
  - `model EventoBot { id, empresaId, telefoneChave String, numeroAutorizadoId Int? (SetNull), tipo String, dados Json?, criadoEm @default(now()); @@index([empresaId, criadoEm]); @@index([empresaId, telefoneChave, tipo, criadoEm]) }`. Tipos usados neste plano: `ACESSO_NEGADO`, `CODIGO_PEDIDO`, `CODIGO_ERRADO`, `CODIGO_BLOQUEADO`, `CODIGO_EXPIRADO`, `ACESSO_ATIVADO`.
  - `Mensagem` ganha `tentativas Int @default(0)`, `proximaTentativaEm DateTime?`, `conteudo Json?`, `enviandoDesde DateTime?`, e `@@index([status, proximaTentativaEm])`; `StatusMensagem` ganha `ENVIANDO`.
  - Relações inversas em `Empresa`, `Usuario`, `Filial` e `Departamento`.

- [ ] **Step 1:** Editar o schema. **Step 2:** Com o banco local rodando (`npm run db:local` em outro terminal): `npx prisma migrate dev --name acesso_whatsapp`. Esperado: migration criada e aplicada, client gerado.
- [ ] **Step 3a:** Em `tests/banco.ts`, acrescentar `criarEmpresaTeste(): Promise<{ empresaId: number; canalId: number; departamentoId: number }>`. Ele cria a empresa, um departamento "Vendas", um canal `DIALOG360` com `webhookToken: 'tok-teste'` e credenciais `{ apiKey: cifrar('k') }` (Task 1), e a `ConfigBot` com `departamentoPadraoId` = Vendas.
- [ ] **Step 3:** `prisma/seed.mjs`: criar `ConfigBot` para a empresa de demonstração apontando para o departamento de Vendas (ou o primeiro que existir).
- [ ] **Step 4:** `node node_modules/typescript/bin/tsc --noEmit` → sem erros.
- [ ] **Step 5:** Commit `feat: modelos de acesso pelo WhatsApp e fila de saída`.

### Task 4: Formato WhatsApp — parser e provedor 360dialog

**Files:**
- Create: `lib/whatsapp/tipos.ts`, `lib/whatsapp/webhook.ts`, `lib/whatsapp/provedor.ts`, `tests/whatsapp-webhook.test.ts`, `tests/whatsapp-provedor.test.ts`

**Interfaces:**
- Produces:
  - `type MensagemEntrada = { wamid: string; de: string; nomePerfil?: string; tipo: 'texto' | 'escolha' | 'midia' | 'outro'; texto?: string; idEscolha?: string; recebidaEm: Date }`. Para `escolha` (button_reply/list_reply), `texto` = título e `idEscolha` = id. Para `midia` (image/audio/video/document/sticker), `texto` = legenda ou `[imagem]`/`[áudio]`/`[vídeo]`/`[documento]`/`[figurinha]`.
  - `type StatusEntrega = { wamid: string; status: 'ENVIADA' | 'ENTREGUE' | 'LIDA' | 'ERRO'; erro?: string }`
  - `type ConteudoSaida = { tipo: 'texto'; texto: string }` (os tipos interativos entram no plano 2)
  - `lerWebhook(corpo: unknown): { mensagens: MensagemEntrada[]; status: StatusEntrega[] }`. Nunca lança erro; ignora o que não reconhece.
  - `montarCorpo(para: string, conteudo: ConteudoSaida): object` → `{ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body, preview_url: false } }`
  - `class ErroEnvio extends Error { definitivo: boolean; status: number }`: é definitivo para 4xx, exceto 429.
  - `interface ProvedorWhatsApp { enviar(para: string, conteudo: ConteudoSaida): Promise<{ wamid: string }> }`
  - `criarProvedor360(apiKey: string, fetchImpl?: typeof fetch): ProvedorWhatsApp`: faz `POST https://waba-v2.360dialog.io/messages` com o cabeçalho `D360-API-KEY` e devolve `messages[0].id`.
  - `provedorDoCanal(canal: { provedor: ProvedorCanal; credenciais: unknown }): ProvedorWhatsApp`: lança `Error('Canal sem apiKey')` se faltar a chave e `Error('Provedor não suportado')` se não for `DIALOG360`.

- [ ] **Step 1: Testes do parser** (fixtures em formato Cloud API: `entry[].changes[].value.{contacts,messages,statuses}`):
  - texto → `{ tipo: 'texto', texto: 'oi', de: '5511988887777', nomePerfil: 'João', wamid }`, com `recebidaEm` vindo do `timestamp` (em segundos);
  - `interactive.button_reply` → `{ tipo: 'escolha', idEscolha: 'b1', texto: 'Sim' }`;
  - `audio` → `{ tipo: 'midia', texto: '[áudio]' }`; `image` com legenda `'foto'` → `texto: 'foto'`;
  - `statuses` `delivered`/`read`/`failed` com `errors[0].title` → `ENTREGUE`/`LIDA`/`ERRO` com `erro`;
  - `lerWebhook(null)` e `lerWebhook({ foo: 1 })` → listas vazias.
- [ ] **Step 2: Testes do provedor** (com `fetchImpl` falso):
  - envia para a URL e o cabeçalho certos com o corpo de `montarCorpo` e devolve `{ wamid: 'wamid.X' }`;
  - resposta 400 → `ErroEnvio` com `definitivo === true`; 429 e 500 → `definitivo === false`; falha de rede → `definitivo === false`.
- [ ] **Step 3:** Rodar → FAIL. **Step 4:** Implementar. **Step 5:** Rodar → PASS. **Step 6:** Commit `feat: parser de webhook e provedor 360dialog`.

### Task 5: Fila de saída

**Files:**
- Create: `lib/whatsapp/fila.ts`, `instrumentation.ts`, `tests/fila.test.ts`, `tests/fila.banco.test.ts`
- Modify: `pages/api/conversas/[id]/mensagens.ts`

**Interfaces:**
- Consumes: `provedorDoCanal`, `ErroEnvio` (Task 4).
- Produces:
  - `dentroDaJanela(ultimaEntradaEm: Date | null, agora: Date): boolean` (≤ 24h)
  - `proximaTentativa(tentativas: number, agora: Date): Date | null`: atrasos de 30 s, 2 min, 10 min, 30 min e 2 h para as tentativas 1 a 5; na 6ª devolve `null`.
  - `enfileirar(dados: { conversaId: number; origem: OrigemMensagem; conteudo: ConteudoSaida; autorId?: number }): Promise<Mensagem>`: grava a `Mensagem` como `SAIDA`/`PENDENTE`, com `texto` e `conteudo`, e atualiza `ultimaMensagem` da conversa. Depois dispara `processarFila()` sem aguardar.
  - `processarFila(agora?: Date, provedorPara?: (canal) => ProvedorWhatsApp): Promise<number>` (quantas processou, no máximo 20 por rodada)
  - `iniciarProcessadorFila(): void` (intervalo de 10 s, idempotente por flag global)
- Regras do `processarFila`:
  - devolve para `PENDENTE` as mensagens em `ENVIANDO` com `enviandoDesde` há mais de 5 min;
  - pega as `PENDENTE` não internas com `proximaTentativaEm` nula ou vencida;
  - reserva cada uma com `updateMany({ where: { id, status: 'PENDENTE' }, data: { status: 'ENVIANDO', enviandoDesde: agora } })` e só segue se `count === 1`;
  - conversa sem canal ou fora da janela → `ERRO` com o texto `'Fora da janela de 24h do WhatsApp: o cliente precisa enviar uma mensagem primeiro.'`;
  - envio com sucesso → `ENVIADA` com `externoId`;
  - `ErroEnvio` definitivo ou sem próxima tentativa → `ERRO` com a mensagem do erro;
  - outros erros → volta para `PENDENTE` com `tentativas + 1` e `proximaTentativaEm`.

- [ ] **Step 1: Testes unitários** (`fila.test.ts`): `dentroDaJanela(agora − 23h59) === true`, `dentroDaJanela(agora − 24h01) === false`, `dentroDaJanela(null) === false`; `proximaTentativa(1, t)` = t + 30 s, `proximaTentativa(5, t)` = t + 2 h, `proximaTentativa(6, t) === null`.
- [ ] **Step 2: Testes com banco** (`fila.banco.test.ts`, provedor falso):
  - mensagem pendente com entrada há 1 h → `ENVIADA` com `externoId`;
  - entrada há 25 h → `ERRO` com a mensagem da janela e o provedor não é chamado;
  - provedor lança um erro não definitivo → `PENDENTE`, `tentativas === 1`, `proximaTentativaEm` = agora + 30 s;
  - **duas chamadas de `processarFila` em paralelo → o provedor é chamado uma vez só**;
  - mensagem em `ENVIANDO` há 6 min → volta e é enviada.
- [ ] **Step 3:** Rodar (`npm test -- fila` e `npm run test:banco`) → FAIL. **Step 4:** Implementar `lib/whatsapp/fila.ts`.
- [ ] **Step 5:** `instrumentation.ts`: `export async function register() { if (process.env.NEXT_RUNTIME === 'nodejs') (await import('./lib/whatsapp/fila')).iniciarProcessadorFila(); }`. Antes, confira na documentação do Next 16 se o arquivo é lido no pages router.
- [ ] **Step 6:** Em `mensagens.ts`, as mensagens não internas do operador passam a usar `enfileirar({ conversaId, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto }, autorId })`. A resposta da rota continua no mesmo formato (`camposMensagem`).
- [ ] **Step 7:** Rodar os dois → PASS. **Step 8:** Commit `feat: fila de saída com retentativas e janela de 24h`.

### Task 6: Regras de acesso

**Files:**
- Create: `lib/acesso/decidir.ts`, `lib/acesso/codigo.ts`, `lib/acesso/textos.ts`, `tests/acesso.test.ts`

**Interfaces:**
- Consumes: `hmac` (Task 1).
- Produces:
  - `gerarCodigo(): string` (6 dígitos com `crypto.randomInt`, zeros à esquerda preservados)
  - `hashCodigo(codigo: string, numeroAutorizadoId: number): string` = `hmac(\`${numeroAutorizadoId}:${codigo}\`)`
  - `conferirCodigo(codigo: string, numeroAutorizadoId: number, hash: string): boolean` (com `timingSafeEqual`)
  - `type EstadoAcesso = { exigirCodigo: boolean; autorizado: null | { id: number; ativo: boolean; ativadoEm: Date | null; codigoHash: string | null; codigoExpiraEm: Date | null; tentativasCodigo: number }; ultimoNegadoEm: Date | null }`
  - `type DecisaoAcesso = { acao: 'ignorar' } | { acao: 'negar' } | { acao: 'liberado' } | { acao: 'pedirCodigo' } | { acao: 'codigoExpirado' } | { acao: 'codigoBloqueado' } | { acao: 'codigoErrado'; restantes: number } | { acao: 'ativar' }`
  - `decidirAcesso(estado: EstadoAcesso, texto: string | undefined, agora: Date): DecisaoAcesso`
  - `TEXTOS_ACESSO` (copiar exatamente):
    - `negado`: `'Este canal é exclusivo para parceiros cadastrados. Fale com seu vendedor para solicitar acesso.'`
    - `pedirCodigo`: `'Olá! Para ativar seu acesso, envie o código de 6 dígitos que seu vendedor passou.'`
    - `codigoErrado`: `'Código incorreto. Você ainda tem {restantes} tentativa(s).'`
    - `codigoBloqueado`: `'Muitas tentativas incorretas. Peça um novo código ao seu vendedor.'`
    - `codigoExpirado`: `'Seu código de ativação expirou. Peça um novo código ao seu vendedor.'`
    - `ativado`: `'Acesso ativado! ✅ Um vendedor vai te atender em instantes.'`
- Ordem das regras do `decidirAcesso`:
  1. Sem autorizado ou inativo → `ignorar` se `ultimoNegadoEm` for de menos de 24h; senão `negar`.
  2. `!exigirCodigo` ou `ativadoEm` preenchido → `liberado`.
  3. `tentativasCodigo >= 5` → `codigoBloqueado`.
  4. Sem `codigoHash` ou `codigoExpiraEm <= agora` → `codigoExpirado`.
  5. Tira os espaços do texto. Se sobrarem exatamente 6 dígitos: código conferido → `ativar`; código errado → `codigoErrado` com `restantes = 5 − (tentativas + 1)`, ou `codigoBloqueado` quando `restantes` chegar a 0.
  6. Qualquer outro caso (inclusive texto `undefined` e mídia) → `pedirCodigo`.

- [ ] **Step 1: Testes**: um caso por regra, incluindo:
  - número não cadastrado e negado há 2 h → `ignorar`; negado há 25 h → `negar`;
  - autorizado inativo → `negar`;
  - `exigirCodigo: false` sem ativação → `liberado`;
  - código certo com espaços (`'482 913'`) → `ativar`;
  - 4 tentativas anteriores e código errado → `codigoBloqueado`;
  - texto `'oi'` → `pedirCodigo`;
  - código expirado e certo → `codigoExpirado`;
  - `gerarCodigo()` sempre casa com `/^\d{6}$/` (100 iterações);
  - `conferirCodigo` não aceita o mesmo código com outro `numeroAutorizadoId`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** Rodar → PASS. **Step 5:** Commit `feat: regras de acesso por código de ativação`.

### Task 7: Recebimento e webhook

**Files:**
- Create: `lib/whatsapp/receber.ts`, `pages/api/webhooks/whatsapp/[token].ts`, `tests/receber.banco.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 4, 5 e 6; `gerarProtocolo` e `registrarEventoSistema` de `lib/conversas.ts`.
- Produces:
  - `receberMensagem(canal: Canal, msg: MensagemEntrada, agora: Date, provedor: ProvedorWhatsApp): Promise<void>`
  - `aplicarStatus(st: StatusEntrega): Promise<void>`: nunca rebaixa o status (a ordem é `ENVIADA < ENTREGUE < LIDA`; `ERRO` sempre grava).
  - Rota `POST /api/webhooks/whatsapp/[token]`: busca o canal ativo pelo token (404 se não houver); executa `lerWebhook`, depois `aplicarStatus` para cada status e `receberMensagem` para cada mensagem, cada uma em `try/catch` com log; responde 200. Se a busca do canal falhar (banco fora), responde 500 para o provedor reenviar. Outros métodos → 405.
- Fluxo do `receberMensagem`:
  1. Se já existe uma `Mensagem` com `externoId = msg.wamid`, encerra (idempotência).
  2. Busca `NumeroAutorizado` por `[canal.empresaId, chaveTelefone(msg.de)]`, a `ConfigBot` e o último `ACESSO_NEGADO` dessa chave.
  3. Sem autorizado, ou inativo: com a decisão `negar`, envia `TEXTOS_ACESSO.negado` **direto pelo provedor**, sem criar contato nem conversa, e grava o `EventoBot ACESSO_NEGADO`. Com `ignorar`, só grava o evento com `dados: { ignorado: true }`. Encerra.
  4. Autorizado: faz upsert do `Contato` (`[empresaId, telefone = msg.de]`, nome do cadastro) e busca a conversa aberta (status diferente de `FINALIZADO`) do contato nesse canal. Se não houver, cria uma com `status: 'BOT'`, `filialId: canal.filialId ?? autorizado.filialId` e `protocolo: gerarProtocolo()`. Grava a `Mensagem` de entrada (`ENTRADA`, `CONTATO`, `externoId`, `RECEBIDA`, `tipo`, `texto`) e atualiza `ultimaMensagem` e `naoLidas + 1`.
  5. `decidirAcesso(...)` → efeitos:
     - `pedirCodigo`, `codigoExpirado` e `codigoBloqueado` → enfileira o texto como `BOT` e grava o evento correspondente;
     - `codigoErrado` → `tentativasCodigo + 1`, enfileira o texto com `{restantes}` e grava `CODIGO_ERRADO`;
     - `ativar` → `ativadoEm = agora` e limpa `codigoHash`. Também enfileira `ativado`, grava `ACESSO_ATIVADO` e segue para o item `liberado`;
     - `liberado` → se a conversa estiver em `BOT`, passa para `FILA` com `departamentoId = config.departamentoPadraoId` e chama `registrarEventoSistema(conversaId, 'Contato autorizado encaminhado para a fila.')`.

- [ ] **Step 1: Testes com banco** (`criarEmpresaTeste` + provedor falso que grava as chamadas):
  - número não cadastrado → 1 envio direto com o texto `negado`, 0 contatos, 1 evento; a segunda mensagem 1 h depois → 0 envios novos;
  - autorizado `5511988887777` com código `'123456'` → a mensagem vem de `551188887777` com o texto `'123456'` → `ativadoEm` preenchido, conversa em `FILA` no departamento Vendas, mensagem `ativado` pendente na fila;
  - **o mesmo wamid entregue duas vezes → 1 mensagem gravada e `tentativasCodigo` sobe só uma vez** (com código errado);
  - autorizado manda `[áudio]` antes de ativar → recebe `pedirCodigo` e a conversa continua em `BOT`;
  - `exigirCodigoAtivacao: false` → a primeira mensagem já cai na `FILA`;
  - `aplicarStatus` de `ENTREGUE` depois de `LIDA` → continua `LIDA`.
- [ ] **Step 2: Teste da rota** com `token` inexistente → 404 (chamando o handler com `req`/`res` falsos).
- [ ] **Step 3:** Rodar → FAIL. **Step 4:** Implementar. **Step 5:** Rodar → PASS. **Step 6:** Commit `feat: webhook do WhatsApp com controle de acesso`.

### Task 8: APIs do painel (autorizados e configuração)

**Files:**
- Create: `pages/api/autorizados/index.ts`, `pages/api/autorizados/[id].ts`, `pages/api/autorizados/importar.ts`, `pages/api/autorizados/opcoes.ts`, `pages/api/config-bot.ts`, `lib/autorizados.ts`, `tests/autorizados-csv.test.ts`
- Modify: `lib/permissoes.ts`

**Interfaces:**
- Produces:
  - Permissão `'acesso.autorizados': { grupo: 'Configuração', nome: 'Números autorizados no WhatsApp' }` (o Administrador já recebe automaticamente).
  - `GET /api/autorizados?busca=` → lista com `id, nome, telefone, tipo, codParc, ativo, situacao ('ATIVO' | 'AGUARDANDO_CODIGO' | 'CODIGO_EXPIRADO' | 'BLOQUEADO' | 'INATIVO'), vendedor {id,nome}, filial {id,nome}, observacao, ativadoEm`. Nunca devolve `codigoHash`.
  - `POST /api/autorizados` `{ nome, telefone, tipo?, codParc?, vendedorId?, filialId?, observacao? }` → 201 `{ autorizado, codigo, codigoExpiraEm }`. O código só aparece aqui; telefone inválido → 400 `'Telefone inválido.'`; duplicado → 409 (padrão de `responderErro`).
  - `PUT /api/autorizados/[id]` com os mesmos campos mais `ativo`.
  - `POST /api/autorizados/[id]?acao=novo-codigo` → `{ codigo, codigoExpiraEm }`: zera as tentativas e limpa `ativadoEm`.
  - `GET /api/autorizados/opcoes` → `{ vendedores: {id,nome}[], filiais: {id,nome}[], departamentos: {id,nome}[] }` (só ativos e só da empresa).
  - `POST /api/autorizados/importar` `{ csv: string }` → `{ aceitos, rejeitados, erros: { linha: number; motivo: string }[] }`. Faz upsert por `telefoneChave` e os importados entram com `ativadoEm = agora`.
  - `lerCsvAutorizados(csv: string): { linhas: LinhaCsv[]; erros: { linha: number; motivo: string }[] }` em `lib/autorizados.ts`. O separador `;` ou `,` é detectado pelo cabeçalho. As colunas, sem diferenciar maiúsculas, são `telefone, nome, tipo, codparc, email_vendedor, codigo_filial`; `telefone` e `nome` são obrigatórias; `tipo` vazio vira `INSTALADOR`. Também exporta `situacaoDo(autorizado, agora, exigirCodigo): string`.
  - `GET/PUT /api/config-bot` `{ exigirCodigoAtivacao, diasValidadeCodigo (1–90), departamentoPadraoId }` com a permissão `acesso.autorizados`. O `departamentoPadraoId` é validado com `garantirDaEmpresa`.
  - Toda escrita chama `auditar(...)`. O código de ativação nunca vai para a auditoria.

- [ ] **Step 1: Testes** do `lerCsvAutorizados` e do `situacaoDo`:
  - CSV com `;`, CSV com `,` e cabeçalho em maiúsculas;
  - linha sem telefone → erro `{ linha: 3, motivo: 'Telefone inválido.' }`, contando o cabeçalho como linha 1;
  - tipo `'cliente'` → `CLIENTE`; tipo `'xyz'` → erro `'Tipo inválido.'`;
  - situações: `ativadoEm` preenchido → `ATIVO`; código válido → `AGUARDANDO_CODIGO`; 5 tentativas → `BLOQUEADO`; `ativo: false` → `INATIVO`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar `lib/autorizados.ts` e as rotas no padrão de `pages/api/departamentos/*`. **Step 4:** Rodar → PASS. Depois, `tsc --noEmit` sem erros.
- [ ] **Step 5:** Commit `feat: APIs de números autorizados`.

### Task 9: Tela "Números autorizados"

**Files:**
- Create: `components/config/ConfigAutorizados.tsx`
- Modify: `components/config/TelaConfiguracoes.tsx` (item `{ id: 'autorizados', nome: 'Números autorizados', permissao: 'acesso.autorizados', tela: ConfigAutorizados }` no grupo ATENDIMENTO)

**Interfaces:**
- Consumes: as APIs da Task 8; `api` e `useDados` de `lib/cliente`; `Painel`, `Tabela`, `Celula`, `Botao`, `Campo`, `Selecao`, `AreaTexto`, `Modal` e `Selo` de `components/ui`.

O que a tela mostra (padrão visual de `ConfigDepartamentos.tsx`):
- Bloco "Acesso pelo WhatsApp" com uma caixa "Exigir código de ativação", os dias de validade do código, o departamento que recebe os autorizados e o botão Salvar.
- Busca e uma tabela com Nome, Telefone, Tipo, Vendedor, Filial, Situação (selo colorido) e Ações (Editar, Novo código, Desativar/Ativar).
- Modal de cadastro e edição.
- Depois de criar ou gerar um código, um modal: **"Passe este código ao instalador: 482913. Ele deve enviá-lo no WhatsApp ao iniciar a conversa. Válido até dd/mm/aaaa. O código não será mostrado novamente."**
- Modal de importação: colar o CSV ou escolher o arquivo, o resumo de aceitos e rejeitados com a lista de erros por linha, e o aviso "Números importados entram já ativados, sem código."

- [ ] **Step 1:** Implementar. **Step 2:** `tsc --noEmit` e `npx eslint components/config/ConfigAutorizados.tsx` limpos.
- [ ] **Step 3:** Verificar no navegador (`npm run dev` com o banco local, login de admin da empresa demo): cadastrar `(11) 98888-7777`, ver o código, aparecer como "Aguardando código", gerar um novo código, desativar, importar um CSV de 3 linhas com 1 inválida (resultado: 2 aceitos e 1 erro na linha 4) e salvar a configuração.
- [ ] **Step 4:** Commit `feat: tela de números autorizados`.

### Task 10: Verificação ponta a ponta

- [ ] **Step 1:** `npm test` e `npm run test:banco` → todos passam.
- [ ] **Step 2:** Com o servidor de desenvolvimento rodando, simular o webhook localmente: `Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/webhooks/whatsapp/<token do canal> -ContentType 'application/json' -Body <fixture de texto>`.
  - Número não cadastrado: aparece o evento e nenhuma conversa.
  - Número cadastrado: a conversa aparece em BOT. Depois do código, ela vai para a fila de Vendas, e o vendedor assume e responde.
  - Sem uma chave real da 360dialog, a mensagem de saída vai para `ERRO` ou para uma retentativa. Isso é esperado e aparece no histórico.
- [ ] **Step 3: Com a conta 360dialog real** (o usuário fornece a chave do canal):
  - cadastrar a chave no canal;
  - registrar o webhook: `POST https://waba-v2.360dialog.io/v1/configs/webhook` com o cabeçalho `D360-API-KEY` e o corpo `{ "url": "https://<domínio>/api/webhooks/whatsapp/<token>" }`;
  - repetir o roteiro do Step 2 com um celular real, incluindo um número não cadastrado.
- [ ] **Step 4:** Atualizar `docs/ROADMAP.md` (fase 2 parcialmente entregue: webhook, fila, acesso) e a spec §4/§5.3 com a decisão do código de ativação, se aprovada.
