# Conexão por QR Code (testes) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conectar um WhatsApp comum ao painel por QR Code (só testes), usando o mesmo pipeline de acesso, fila e status do canal oficial.

**Architecture:** Baileys roda dentro do processo do Next (como a fila). Um gerenciador de sessões em `globalThis` mantém um socket por canal, converte eventos da biblioteca em `MensagemEntrada`/`StatusEntrega` (funções puras) e entrega a `receberMensagem`/`aplicarStatus`. O envio usa o socket do canal via `provedorDoCanal`. A biblioteca entra por uma fábrica injetável, para os testes usarem um socket falso.

**Tech Stack:** Next 16 (pages router), Prisma 6, PostgreSQL, Vitest 3, `baileys` 7.x, `qrcode`.

**Spec:** `docs/superpowers/specs/2026-12-12-qrcode-e-editor-de-fluxo-design.md` (§5)

## Global Constraints

- Funcionalidade desligada sem `WHATSAPP_QRCODE=1` no `.env`: criar canal QR → 400; conectar → 400; boot não reconecta.
- Mensagem de recusa do flag: `O canal por QR Code está desligado. Ligue com WHATSAPP_QRCODE=1 no .env (só para testes).`
- Sessões em `.whatsapp-sessao/canal-<id>/` (no `.gitignore`); nunca devolvidas ao front.
- No canal QR, número não cadastrado/desativado: nada gravado, nada enviado.
- Ignorar: grupos (`@g.us`), `status@broadcast`, `@newsletter`, `fromMe`, reação, protocolo.
- Comandos: prefixar com `$env:Path = "C:\Program Files\nodejs;$env:Path";`. Sem git: passos de commit viram linha no ledger.
- Testes de banco: `npm run test:banco -- <arquivo>`; unitários: `npm test -- <arquivo>`.
- Textos de interface em português.

## Review Focus

- Mensagem de LID sem telefone alternativo → ignorada (não cria contato com número errado).
- HMR do `next dev` recarregando o módulo → não abre um segundo socket para o mesmo canal.
- Conexão cai com o painel enviando → mensagem volta a PENDENTE com backoff, não ERRO.
- Desconectar durante reconexão agendada → não reconecta depois.
- Número conectado ≠ cadastrado → aviso na tela, cadastro intacto.

---

### Task 1: Flag, enum e recursos

**Files:**
- Modify: `prisma/schema.prisma` (enum `ProvedorCanal` + `WHATSAPP_QRCODE`), nova migração `canal_qrcode` (`ALTER TYPE "ProvedorCanal" ADD VALUE 'WHATSAPP_QRCODE';`)
- Create: `lib/whatsapp/qrcode/habilitado.ts`, `pages/api/canais/recursos.ts`
- Modify: `lib/canais.ts` (`lerProvedor`), `.env.example`, `.gitignore`
- Test: `tests/canais.banco.test.ts`

**Interfaces:**
- Produces: `qrcodeHabilitado(): boolean` (`process.env.WHATSAPP_QRCODE === '1'`); `MSG_QRCODE_DESLIGADO` (texto do Global Constraints); `GET /api/canais/recursos` → `{ qrcode: boolean }` (permissão `config.canais`).

- [ ] **Step 1: testes** — `POST /api/canais` com `provedor:'WHATSAPP_QRCODE'` sem a variável → 400 `MSG_QRCODE_DESLIGADO`; com `vi.stubEnv('WHATSAPP_QRCODE','1')` → 201 `provedor:'WHATSAPP_QRCODE'`; `GET recursos` → `{qrcode:false}` / `{qrcode:true}`.
- [ ] **Step 2:** rodar `npm run test:banco -- tests/canais.banco.test.ts` → FAIL (provedor inválido / rota inexistente).
- [ ] **Step 3:** schema + migração (`npx prisma migrate dev --name canal_qrcode --create-only` e depois `npx prisma migrate deploy` + `npx prisma generate`; se o guarda de IA bloquear, escrever o SQL à mão). `lerProvedor` recusa `WHATSAPP_QRCODE` com `ErroHttp(400, MSG_QRCODE_DESLIGADO)` quando desligado. `.gitignore`: `.whatsapp-sessao/`. `.env.example`: `WHATSAPP_QRCODE=` com comentário de risco.
- [ ] **Step 4:** rodar de novo → PASS; `npm run test:banco` inteiro verde.

### Task 2: Conversor Baileys → tipos do painel (puro)

**Files:**
- Create: `lib/whatsapp/qrcode/converter.ts`
- Test: `tests/qrcode-converter.test.ts`

**Interfaces:**
- Produces:
  - `type MensagemBaileys = { key: { id?: string|null; remoteJid?: string|null; remoteJidAlt?: string|null; fromMe?: boolean|null }; message?: Record<string, any>|null; pushName?: string|null }`
  - `telefoneDoJid(jid?: string|null): string|null` — só `…@s.whatsapp.net` (tira `:device`); demais → null
  - `jidDoTelefone(telefone: string): string` → `${telefone}@s.whatsapp.net`
  - `lerMensagemBaileys(m: MensagemBaileys, agora: Date): MensagemEntrada|null`
  - `lerStatusBaileys(u: { key: { id?: string|null; fromMe?: boolean|null }; update: { status?: number|null } }): StatusEntrega|null`

- [ ] **Step 0:** instalar `npm install baileys qrcode` e `npm install -D @types/qrcode`; conferir em `node_modules/baileys/lib/Types` o nome do campo do telefone alternativo (`remoteJidAlt`) e os códigos de status (`proto.WebMessageInfo.Status`). Divergência → ajustar os tipos e registrar `Ruling:`.
- [ ] **Step 1: testes** (tabela):
  - `conversation:'oi'` de `5511988887777@s.whatsapp.net` → `{wamid:id, de:'5511988887777', tipo:'texto', texto:'oi', nomePerfil}`
  - `extendedTextMessage.text` → texto; `imageMessage.caption:'foto'` → `tipo:'midia', texto:'foto'`; `audioMessage` → `midia` sem texto; `ephemeralMessage.message.conversation` e `viewOnceMessageV2.message.imageMessage` são desembrulhados
  - remetente `123@lid` com `remoteJidAlt:'5511988887777@s.whatsapp.net'` → `de:'5511988887777'`; `@lid` sem alternativo → null
  - `fromMe:true`, `@g.us`, `status@broadcast`, `@newsletter`, `reactionMessage`, `protocolMessage`, `message:null`, sem `key.id` → null
  - tipo desconhecido (`locationMessage`) → `tipo:'outro'`
  - status: 2→ENVIADA, 3→ENTREGUE, 4 e 5→LIDA, 0→ERRO (`erro:'Falha no envio pelo WhatsApp'`), `fromMe:false` → null, status ausente → null
  - `telefoneDoJid('5511988887777:12@s.whatsapp.net')` → `'5511988887777'`
- [ ] **Step 2:** `npm test -- tests/qrcode-converter.test.ts` → FAIL (módulo inexistente).
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** → PASS.

### Task 3: Desconhecido ignorado em silêncio no canal QR

**Files:**
- Modify: `lib/whatsapp/receber.ts` (`processarRecebida`)
- Test: `tests/receber.banco.test.ts`

- [ ] **Step 1: testes** — canal com `provedor:'WHATSAPP_QRCODE'`: mensagem de número não cadastrado → 0 `EventoBot`, 0 `Contato`, `provedor.enviar` não chamado; número desativado → idem; número ativado → conversa criada (igual ao 360).
- [ ] **Step 2:** → FAIL (recusa enviada e evento gravado).
- [ ] **Step 3:** antes de `recusar`: `if (canal.provedor === 'WHATSAPP_QRCODE') return;`
- [ ] **Step 4:** → PASS; suíte de banco verde.

### Task 4: Gerenciador de sessões

**Files:**
- Create: `lib/whatsapp/qrcode/sessao.ts`, `lib/whatsapp/qrcode/baileys.ts` (fábrica real)
- Test: `tests/qrcode-sessao.banco.test.ts`

**Interfaces:**
- Consumes: `lerMensagemBaileys`, `lerStatusBaileys`, `receberMensagem`, `aplicarStatus`, `provedorDoCanal`
- Produces (`sessao.ts`):
  - `type EstadoConexao = { status: 'DESCONECTADO'|'AGUARDANDO_QR'|'CONECTANDO'|'CONECTADO'|'ERRO'; qr?: string; numero?: string; erro?: string }`
  - `type SocketWhatsApp = { ev: { on(evento: string, fn: (dados: any) => void): void }; user?: { id: string }|null; sendMessage(jid: string, conteudo: { text: string }): Promise<{ key: { id?: string|null } }|undefined>; logout(): Promise<void>; end(erro?: Error): void }`
  - `type FabricaSocket = (pasta: string) => Promise<{ sock: SocketWhatsApp; salvarCredenciais: () => Promise<void> }>`
  - `configurarSessoes(o: { fabrica?: FabricaSocket; pastaBase?: string; esperaReconexaoMs?: (tentativa: number) => number }): void` (testes)
  - `conectar(canalId: number): Promise<EstadoConexao>` — idempotente: socket existente é reaproveitado
  - `desconectar(canalId: number): Promise<void>` — logout, fecha, apaga a pasta, cancela reconexão
  - `estadoConexao(canalId: number): EstadoConexao`
  - `socketConectado(canalId: number): SocketWhatsApp|null`
  - `reconectarSalvas(): Promise<void>` — canais QR ativos com pasta existente
- Produces (`baileys.ts`): `fabricaBaileys: FabricaSocket` — `import('baileys')`, `useMultiFileAuthState(pasta)`, `makeWASocket({ auth, logger silencioso, markOnlineOnConnect:false, syncFullHistory:false })`.

Regras: `connection.update.qr` → AGUARDANDO_QR; `connection:'open'` → CONECTADO, `numero` = `telefoneDoJid(sock.user.id)`, `Canal.status=CONECTADO`; `close` com `lastDisconnect.error.output.statusCode === 401` → apaga pasta, DESCONECTADO (`Canal.status=DESCONECTADO`); outro `close` → reconecta após `esperaReconexaoMs(n)` (padrão `min(1000*2^n, 60000)`), salvo se `desconectar` foi chamado. `creds.update` → `salvarCredenciais`. `messages.upsert` com `type:'notify'` → para cada: `lerMensagemBaileys`; não nulo → carrega o canal do banco e chama `receberMensagem(canal, msg, new Date(), provedorDoCanal(canal))`. `messages.update` → `lerStatusBaileys` → `aplicarStatus`. Erros dentro dos handlers só vão para o log. Mapa de sessões em `globalThis.__sessoesWhatsApp`.

- [ ] **Step 1: testes** com socket falso (`EventEmitter` + `sendMessage`/`logout`/`end` espiões) e `pastaBase` temporária:
  - emitir `{qr:'abc'}` → `estadoConexao` = `{status:'AGUARDANDO_QR', qr:'abc'}`
  - `{connection:'open'}` com `user.id='5511999990000:3@s.whatsapp.net'` → CONECTADO, `numero:'5511999990000'`, `Canal.status` CONECTADO
  - `messages.upsert` notify de número ativado → conversa criada na FILA (sem fluxo)
  - `conectar` duas vezes → fábrica chamada 1 vez
  - `close` 401 → pasta apagada, DESCONECTADO
  - `close` 428 → fábrica chamada de novo (espera 0 ms)
  - `desconectar` → `logout` chamado, pasta apagada, sem reconexão
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** → PASS.

### Task 5: Envio pelo socket

**Files:**
- Modify: `lib/whatsapp/provedor.ts` (`provedorDoCanal` recebe `{ id, provedor, credenciais }`)
- Test: `tests/qrcode-sessao.banco.test.ts`

**Interfaces:**
- Produces: `criarProvedorQrcode(canalId: number): ProvedorWhatsApp`; `MSG_QRCODE_DESCONECTADO = 'WhatsApp (QR Code) desconectado. Conecte em Configurações → Canais.'`

- [ ] **Step 1: testes** — conectado: `enfileirar` + `processarFila()` → `sendMessage('5511988887777@s.whatsapp.net', {text})`, mensagem ENVIADA com `externoId` = id do falso; desconectado → mensagem PENDENTE com `erro` = `MSG_QRCODE_DESCONECTADO` e `proximaTentativaEm` preenchido; flag desligado → ERRO `MSG_QRCODE_DESLIGADO`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** sem socket → `ErroEnvio(MSG_QRCODE_DESCONECTADO, 0, false)`; exceção do `sendMessage` → `ErroEnvio(mensagem, 0, false)`; sem id → `ErroEnvio(…, 0, false)`; desligado → `ErroEnvio(MSG_QRCODE_DESLIGADO, 0, true)`.
- [ ] **Step 4:** → PASS; suíte inteira verde (`npm test`, `npm run test:banco`).

### Task 6: Rotas, boot e janela de conexão

**Files:**
- Create: `pages/api/canais/[id]/qrcode.ts`
- Modify: `instrumentation.ts`, `components/config/ConfigCanais.tsx`
- Test: `tests/qrcode-sessao.banco.test.ts`

**Interfaces:**
- Produces: `GET /api/canais/[id]/qrcode` → `{ status, qr: string|null (data URL PNG), numero: string|null, numeroCadastrado: string, divergente: boolean }`; `POST ?acao=conectar|desconectar` → mesmo formato. Permissão `config.canais`; canal de outro provedor → 400 `Este canal não usa QR Code.`; flag desligado → 400. Auditoria `conectar-qrcode`/`desconectar-qrcode`.

- [ ] **Step 1: testes** — POST conectar (fábrica falsa emite qr) → GET devolve `qr` começando com `data:image/png;base64,`; canal DIALOG360 → 400; `divergente` true quando o número conectado tem outra chave.
- [ ] **Step 2:** → FAIL. **Step 3:** implementar rota; `instrumentation.ts` chama `reconectarSalvas()` quando `qrcodeHabilitado()`. **Step 4:** → PASS.
- [ ] **Step 5: tela** — `ConfigCanais`: lê `/api/canais/recursos`; opção "WhatsApp comum (QR Code) — só testes" no provedor quando ligado; canal QR esconde credenciais e "Webhook" e mostra "Conectar"; janela consulta o GET a cada 2 s, mostra QR/estado/número, aviso "O WhatsApp pode bloquear números que usam automação não oficial. Use um chip secundário. Em produção use a 360dialog." e "Desconectar" (com confirmação).
- [ ] **Step 6:** `tsc`, `eslint`, e no navegador com `WHATSAPP_QRCODE=1`: criar canal QR, Conectar → imagem do QR aparece. A leitura do QR e a conversa real ficam com o usuário (celular dele).
