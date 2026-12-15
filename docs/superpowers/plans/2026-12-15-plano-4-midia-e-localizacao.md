# Plano 4 — Mídia e localização no chat

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anexos (imagem, vídeo, documento), áudio gravado e localização, enviados e recebidos, no chat com cliente (WhatsApp 360dialog e QR Code) e no chat interno.

**Architecture:** Um módulo de armazenamento em disco (`lib/arquivos/`) guarda todo arquivo sob `empresaId`, registrado na tabela `Arquivo`. O operador primeiro sobe o arquivo (`POST /api/arquivos`, que valida o tipo pelo conteúdo e converte voz para ogg/opus com ffmpeg) e depois envia a mensagem referenciando o `arquivoId`; a fila carrega os bytes e o provedor os envia. Na entrada, os parsers descrevem a mídia/localização e `receber.ts` baixa a mídia **só depois** da verificação de acesso. Download por `GET /api/arquivos/[id]` com a mesma regra de visibilidade das conversas.

**Tech Stack:** Next 16 (pages router), Prisma 6 + PostgreSQL, Baileys 7, 360dialog Cloud API, `ffmpeg-static`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-midia-temas-servidor-design.md` (Parte 1 e "Decisões do Claude após a revisão").

## Global Constraints

- Trabalhar num branch `plano-4-midia` (o repositório está em `main`, com trabalho anterior não commitado: o primeiro commit do branch inclui só os arquivos deste plano, por caminho).
- Next 16: antes de escrever rota com corpo binário, ler `node_modules/next/dist/docs/02-pages/03-building-your-application/01-routing/07-api-routes.md` (`export const config = { api: { bodyParser: false } }`).
- Limite de upload do operador: **16 MB** (`LIMITE_UPLOAD = 16 * 1024 * 1024`). Limite de mídia recebida do WhatsApp: **100 MB**. Áudio gravado: até **5 minutos**.
- Arquivo salvo com nome gerado (`<empresaId>/<randomUUID>`), nunca com o nome original; nome original só no banco.
- Tipo validado pela assinatura dos bytes (Task 1); HTML, SVG, executáveis e o que não for reconhecido são recusados com "Tipo de arquivo não permitido.".
- Download: `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=3600`, `Content-Security-Policy: sandbox`; `inline` só para `image/jpeg|png|webp|gif`, `audio/*`, `video/mp4`, `application/pdf`; o resto `attachment; filename*=UTF-8''<nome codificado>`.
- Mídia de número não autorizado/desativado **nunca** é baixada (download acontece depois de `gravarEntrada` decidir que o contato é autorizado).
- Mídia do chat interno: só remetente e destinatário abrem. Arquivo ainda não enviado: só quem subiu abre.
- Arquivos sem mensagem há mais de 24h são apagados; arquivos no disco sem linha em `Arquivo` (empresa/conversa apagada) também.
- Pasta: `PASTA_ARQUIVOS` (lida a cada uso), padrão `path.join(process.cwd(), '.arquivos')`. `.arquivos/` no `.gitignore`.
- Nenhuma mudança em `lib/fluxo/`: o motor continua recebendo `msg.texto` como hoje (mídia → legenda ou marcador; localização → `undefined`).
- Textos de tela e erros em português. Nada de segredo (apiKey) em log ou resposta.
- Ao fim de cada task: `npm test`, `npm run test:banco`, `node node_modules/typescript/bin/tsc --noEmit` e `node node_modules/eslint/bin/eslint.js components lib pages tests instrumentation.ts` verdes. Prefixar comandos com `$env:Path = "C:\Program Files\nodejs;$env:Path";` e ter o banco local no ar (porta 5433) para os testes de banco.

## Review Focus

1. Arquivo com extensão trocada (ex.: `.html` renomeado para `.pdf`, `.svg` como `.png`) → recusado no upload; nunca servido inline.
2. Usuário de outra empresa, ou operador sem acesso à filial da conversa, pedindo `/api/arquivos/<id>` → 404, sem revelar existência.
3. Contato não cadastrado (QR e 360dialog) mandando foto → nada baixado, nada no disco.
4. Download da mídia falhando (360dialog fora do ar) → mensagem gravada com marcador e sem arquivo, fluxo segue; o chat mostra "mídia indisponível".
5. Arquivo apagado do disco antes da fila enviar → mensagem vai para ERRO definitivo "Arquivo não encontrado.", sem retentativas infinitas.

Os testes de cada item estão nas tasks 1, 3, 6 e 7.

---

### Task 1: Armazenamento, tabela `Arquivo` e detecção de tipo

**Files:**
- Modify: `prisma/schema.prisma`, `.gitignore`, `.env.example`
- Create: `prisma/migrations/20261215120000_arquivos/migration.sql` (gerada com `npx prisma migrate dev --name arquivos --create-only`, revisada, depois aplicada), `lib/arquivos/tipo.ts`, `lib/arquivos/armazenamento.ts`
- Test: `tests/arquivos-tipo.test.ts`, `tests/arquivos.banco.test.ts`

**Interfaces:**
- Produces:
  - Prisma `Arquivo { id, empresaId, nome, mime, tamanho Int, caminho String @unique, enviadoPorId Int?, criadoEm }` (relação com `Empresa` onDelete Cascade, com `Usuario` onDelete SetNull); `Mensagem.arquivoId Int?` e `MensagemInterna.arquivoId Int?` (onDelete SetNull); `MensagemInterna.tipo String @default("texto")`, `MensagemInterna.conteudo Json?`.
  - `type CategoriaArquivo = 'imagem' | 'video' | 'audio' | 'documento'`
  - `detectarTipo(dados: Buffer, nome: string): { mime: string; categoria: CategoriaArquivo } | null`
  - `tipoWhatsApp(mime: string): 'imagem' | 'video' | 'audio' | 'documento'` — o que o WhatsApp aceita em cada tipo: imagem = jpeg/png; vídeo = mp4; áudio = ogg/mpeg/mp4/aac; todo o resto (webp, gif, m4v...) = documento.
  - `pastaArquivos(): string`
  - `salvarArquivo(d: { empresaId: number; dados: Buffer; nome: string; mime: string; enviadoPorId?: number | null }): Promise<Arquivo>`
  - `lerArquivo(a: { caminho: string }): Promise<Buffer>` (lança `ErroArquivoAusente` se o arquivo sumiu do disco)
  - `caminhoAbsoluto(caminho: string): string` (recusa `..` e caminho absoluto)
  - `limparArquivos(agora: Date): Promise<{ removidos: number }>`

- [ ] **Step 1: Testes de `detectarTipo`** em `tests/arquivos-tipo.test.ts`. Usar bytes montados no próprio teste:
  - jpeg `FF D8 FF E0` → `{ mime: 'image/jpeg', categoria: 'imagem' }`
  - png (8 bytes `89 50 4E 47 0D 0A 1A 0A`) → `image/png`
  - `RIFF????WEBP` → `image/webp`
  - `GIF89a` → `image/gif`
  - `????ftypisom` → `video/mp4` / `video`; `????ftypM4A ` → `audio/mp4` / `audio`
  - `%PDF-1.7` → `application/pdf` / `documento`
  - `OggS` → `audio/ogg`; `1A 45 DF A3` → `audio/webm`; `ID3` → `audio/mpeg`
  - `PK\x03\x04` + nome `orc.xlsx` → `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`; `orc.docx` → wordprocessingml; `pacote.zip` → `application/zip`; `PK..` + `x.exe` → `null`
  - `D0 CF 11 E0` + `a.xls` → `application/vnd.ms-excel`; `a.doc` → `application/msword`
  - texto UTF-8 + `lista.csv` → `text/csv`; + `nota.txt` → `text/plain`; texto com byte `00` → `null`
  - `<!DOCTYPE html>` + `x.pdf` → `null`; `<svg` + `a.png` → `null`; `MZ` + `a.exe` → `null`; Buffer vazio → `null`
  - `tipoWhatsApp`: `image/jpeg` → `imagem`, `image/webp` → `documento`, `video/mp4` → `video`, `audio/ogg` → `audio`, `application/pdf` → `documento`

- [ ] **Step 2: Rodar** `npm test -- arquivos-tipo` → FAIL (módulo não existe).
- [ ] **Step 3: Implementar `lib/arquivos/tipo.ts`.** Para texto: aceito só com extensão `.txt`/`.csv`, sem byte `00` e decodificável por `new TextDecoder('utf-8', { fatal: true })`.
- [ ] **Step 4: Rodar** → PASS.
- [ ] **Step 5: Schema e migração.** Acrescentar os campos e relações da seção Interfaces. Gerar com `--create-only`, conferir que o SQL só cria/adiciona (nenhum DROP), aplicar com `npx prisma migrate dev`. `.gitignore`: `.arquivos/`. `.env.example`: bloco comentado `PASTA_ARQUIVOS=` ("pasta onde ficam fotos, áudios e documentos do chat; vazio = .arquivos na pasta do painel; inclua no backup").
- [ ] **Step 6: Testes de armazenamento** em `tests/arquivos.banco.test.ts` (cada teste aponta `process.env.PASTA_ARQUIVOS` para uma pasta nova em `os.tmpdir()`):
  - `salvarArquivo` grava em `<pasta>/<empresaId>/<uuid>`, cria a linha com `tamanho` = bytes, e `lerArquivo` devolve os mesmos bytes;
  - `caminhoAbsoluto('../x')` e `caminhoAbsoluto('C:/x')` lançam erro;
  - `limparArquivos(agora)`: remove (linha e disco) arquivo sem mensagem criado há 25h; mantém o criado há 23h; mantém o de 25h ligado a uma `Mensagem`; mantém o ligado a `MensagemInterna`; remove do disco um arquivo `<empresaId>/<uuid>` que não tem linha e foi modificado há mais de 1h; devolve `removidos` = 2;
  - apagar a empresa (cascata) e chamar `limparArquivos` deixa a pasta da empresa vazia.
- [ ] **Step 7: Rodar** `npm run test:banco` → FAIL; **implementar** `lib/arquivos/armazenamento.ts`; rodar → PASS.
- [ ] **Step 8: Commit** `feat(arquivos): armazenamento em disco e deteccao de tipo`.

### Task 2: Conversão de voz para ogg/opus

**Files:**
- Modify: `package.json` (`ffmpeg-static` em dependencies)
- Create: `lib/arquivos/voz.ts`
- Test: `tests/arquivos-voz.test.ts`

**Interfaces:**
- Produces: `converterParaVoz(dados: Buffer): Promise<Buffer>` — ffmpeg via `ffmpeg-static`, `-i pipe:0 -vn -ac 1 -ar 48000 -c:a libopus -b:a 32k -f ogg pipe:1`, tempo máximo 60 s; falha → `Error('Não foi possível converter o áudio.')`.

- [ ] **Step 1: `npm install ffmpeg-static`.** Se o download do binário for bloqueado na máquina, parar e avisar (não seguir sem conversão).
- [ ] **Step 2: Teste** — gerar no próprio teste um webm de 1 s com o ffmpeg de `ffmpeg-static` (`-f lavfi -i sine=frequency=440:duration=1 -c:a libopus -f webm pipe:1`), passar a `converterParaVoz` e verificar que o resultado começa com `OggS` e que `detectarTipo(resultado, 'voz.ogg')?.mime === 'audio/ogg'`. Segundo teste: `converterParaVoz(Buffer.from('lixo'))` rejeita com `'Não foi possível converter o áudio.'`.
- [ ] **Step 3: Rodar** → FAIL; **implementar**; rodar → PASS.
- [ ] **Step 4: Commit** `feat(arquivos): conversao de audio para mensagem de voz`.

### Task 3: Rotas de upload e download

**Files:**
- Create: `lib/arquivos/acesso.ts`, `pages/api/arquivos/index.ts`, `pages/api/arquivos/[id].ts`
- Test: `tests/arquivos-acesso.banco.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2; `rota`, `empresaDa`, `ErroHttp` (`lib/api.ts`); `whereVisivel` (`lib/conversas.ts`).
- Produces:
  - `type ArquivoResumo = { id: number; nome: string; mime: string; tamanho: number }`
  - `registrarUpload(ctx: Contexto, d: { dados: Buffer; nome: string; voz: boolean }): Promise<ArquivoResumo>` — vazio → 400 "Arquivo vazio."; > `LIMITE_UPLOAD` → 413 "Arquivo maior que 16 MB."; `detectarTipo` null → 400 "Tipo de arquivo não permitido."; `voz` exige `audio/webm` ou `audio/ogg` e converte (resultado `voz.ogg`, `audio/ogg`).
  - `arquivoVisivel(ctx: Contexto, id: number): Promise<Arquivo>` — 404 "Arquivo não encontrado." se: outra empresa; ligado a `Mensagem` de conversa fora de `whereVisivel(ctx)`; ligado a `MensagemInterna` em que o usuário não é remetente nem destinatário; solto e `enviadoPorId !== ctx.usuario.id`.
  - `POST /api/arquivos?voz=1` — corpo binário (`bodyParser: false`), nome em `X-Nome-Arquivo` (encodeURIComponent; padrão `arquivo`), lê o stream e corta em `LIMITE_UPLOAD + 1`; permissão `['atendimento.responder', 'interno.usar']`; 201 com `ArquivoResumo`.
  - `GET /api/arquivos/[id]` — permissão `['atendimento.ver', 'interno.usar']`; cabeçalhos das Global Constraints; transmite o arquivo (`createReadStream(caminhoAbsoluto(...))`); arquivo ausente no disco → 404.

- [ ] **Step 1: Testes** em `tests/arquivos-acesso.banco.test.ts` (usar `criarEmpresaTeste`, `sessaoAdmin` e `carregarContexto` com o token, ou montar o ctx como os outros testes de banco fazem):
  - `registrarUpload` com png → resumo com `mime: 'image/png'` e linha com `enviadoPorId` do usuário;
  - com `<!DOCTYPE html>` nomeado `a.pdf` → ErroHttp 400 "Tipo de arquivo não permitido.";
  - com 16 MB + 1 byte → 413;
  - `voz: true` com png → 400;
  - `arquivoVisivel`: dono do upload solto → ok; outro usuário da mesma empresa com arquivo solto → 404; usuário de outra empresa → 404; arquivo ligado a mensagem de conversa de filial que o operador não vê (`todasFiliais: false`, sem a filial) → 404; arquivo de `MensagemInterna` para remetente/destinatário → ok, para terceiro da empresa → 404.
- [ ] **Step 2: Rodar** → FAIL; **implementar** `lib/arquivos/acesso.ts` e as duas rotas (finas: só leitura do stream/cabeçalhos em volta das funções testadas); rodar → PASS.
- [ ] **Step 3: Verificar** com o painel no ar (`preview_start painel`): no navegador logado, `fetch('/api/arquivos', { method: 'POST', headers: { 'X-Nome-Arquivo': 'a.png' }, body: <png> })` → 201; `GET /api/arquivos/<id>` → 200 com `content-type: image/png`, `x-content-type-options: nosniff`; um `.html` → 400. Apagar o arquivo de teste depois (linha + disco).
- [ ] **Step 4: Commit** `feat(arquivos): rotas de upload e download com controle de acesso`.

### Task 4: Tipos de entrada/saída e leitura de mídia e localização

**Files:**
- Modify: `lib/whatsapp/tipos.ts`, `lib/whatsapp/webhook.ts`, `lib/whatsapp/qrcode/converter.ts`
- Create: `lib/localizacao.ts`
- Test: `tests/whatsapp-webhook.test.ts`, `tests/qrcode-converter.test.ts`, `tests/localizacao.test.ts`

**Interfaces:**
- Produces (em `lib/whatsapp/tipos.ts`):
  - `type Localizacao = { latitude: number; longitude: number; nome?: string; endereco?: string }`
  - `type TipoMidia = 'imagem' | 'video' | 'audio' | 'documento' | 'figurinha'`
  - `type MidiaEntrada = { tipo: TipoMidia; mime?: string; nome?: string; /** id da mídia na 360dialog */ id?: string; /** WAMessage original (Baileys), para baixar */ bruta?: unknown }`
  - `MensagemEntrada.tipo` ganha `'localizacao'`; novos campos opcionais `midia?: MidiaEntrada` e `localizacao?: Localizacao`. Mídia continua com `tipo: 'midia'` e `texto` = legenda ou marcador (`[imagem]`, `[áudio]`, `[vídeo]`, `[documento]`, `[figurinha]` — o QR passa a usar os mesmos marcadores quando não há legenda). Localização: `texto` **ausente**.
  - `ConteudoSaida` vira união: `{ tipo: 'texto'; texto: string; acesso?: boolean } | { tipo: 'midia'; midia: 'imagem' | 'video' | 'audio' | 'documento'; arquivoId: number; legenda?: string } | { tipo: 'localizacao'; localizacao: Localizacao }`
  - `textoDaSaida(c: ConteudoSaida, nomeArquivo?: string): string` — texto → texto; mídia → legenda ou marcador; localização → `📍 ` + (nome ?? 'Localização').
  - `textoDaEntrada(m: MensagemEntrada): string` — texto/legenda/marcador; localização → `📍 ` + (nome ?? 'Localização').
- Produces (em `lib/localizacao.ts`): `validarLocalizacao(v: unknown): Localizacao` (lança `ErroHttp(400, 'Localização inválida.')`; latitude −90..90, longitude −180..180, números finitos; nome e endereço aparados, até 200 caracteres); `lerCoordenadas(texto: string): { latitude: number; longitude: number } | null` (aceita `-23.5505, -46.6333`, com ou sem espaço, vírgula ou ponto-e-vírgula como separador); `linkMapa(l: { latitude: number; longitude: number }): string` → `https://www.google.com/maps?q=<lat>,<long>`.

- [ ] **Step 1: Testes.**
  - webhook: `type: 'image'` com `image: { id: 'MID1', mime_type: 'image/jpeg', caption: 'peça' }` → `{ tipo: 'midia', texto: 'peça', midia: { tipo: 'imagem', id: 'MID1', mime: 'image/jpeg' } }`; `document` com `filename: 'orc.pdf'` sem caption → `texto: '[documento]'`, `midia.nome: 'orc.pdf'`; `sticker` → `midia.tipo: 'figurinha'`; `type: 'location'` com `location: { latitude: -23.5, longitude: -46.6, name: 'Obra', address: 'Rua X' }` → `{ tipo: 'localizacao', localizacao: {...} }` sem `texto`; location sem latitude → `tipo: 'outro'`.
  - converter: `imageMessage: { mimetype: 'image/jpeg', caption: 'x' }` → `midia: { tipo: 'imagem', mime: 'image/jpeg', bruta: <a mensagem inteira> }`, `texto: 'x'`; `audioMessage` sem legenda → `texto: '[áudio]'`; `documentMessage.fileName` → `midia.nome`; `locationMessage: { degreesLatitude, degreesLongitude, name, address }` e `liveLocationMessage` → `tipo: 'localizacao'`.
  - localizacao: `lerCoordenadas('-23.5505, -46.6333')` → números; `'91, 0'` → null; `'abc'` → null; `validarLocalizacao({ latitude: 'x' })` lança; `textoDaSaida` dos três tipos; `linkMapa`.
- [ ] **Step 2: Rodar** `npm test` → FAIL nos novos; **implementar**. Ajustar todos os usos de `conteudo.texto` que o compilador apontar (`fila.ts`, `receber.ts`, `provedor.ts`) usando `textoDaSaida` ou estreitando `tipo === 'texto'` — sem mudar comportamento de texto. Rodar `npm test`, `tsc` → PASS.
- [ ] **Step 3: Commit** `feat(whatsapp): tipos e leitura de midia e localizacao`.

### Task 5: Provedores — enviar mídia/localização e baixar mídia

**Files:**
- Modify: `lib/whatsapp/provedor.ts`, `lib/whatsapp/qrcode/sessao.ts` (tipo `SocketWhatsApp.sendMessage` aceita `Record<string, unknown>`), `lib/whatsapp/qrcode/baileys.ts` (exportar o download)
- Test: `tests/whatsapp-provedor.test.ts`

**Interfaces:**
- Consumes: Task 4 (`ConteudoSaida`, `MidiaEntrada`).
- Produces:
  - `type AnexoSaida = { dados: Buffer; mime: string; nome: string }`
  - `ProvedorWhatsApp.enviar(para: string, conteudo: ConteudoSaida, anexo?: AnexoSaida): Promise<{ wamid: string }>` — conteúdo `midia` sem anexo → `ErroEnvio('Arquivo não encontrado.', 0, true)`.
  - `ProvedorWhatsApp.baixarMidia(midia: MidiaEntrada): Promise<{ dados: Buffer; mime: string }>`; recusa acima de 100 MB.
  - 360dialog: mídia = `POST https://waba-v2.360dialog.io/media` (multipart `file`, `type` = mime, `messaging_product=whatsapp`) → `{ id }`, depois `/messages` com `type` `image|video|audio|document` e `{ id, caption? }` (documento também `filename`; áudio sem caption). Localização = `type: 'location'`, `location: { latitude, longitude, name?, address? }`. Baixar = `GET https://waba-v2.360dialog.io/<id>` → `{ url }`; baixar a `url` trocando a origem por `https://waba-v2.360dialog.io` (mesmo caminho e query), com `D360-API-KEY`. **Conferir esses dois endereços na documentação da 360dialog antes de implementar**; se divergirem, seguir a documentação e registrar no ledger.
  - QR/Baileys: imagem `{ image, caption, mimetype }`; vídeo `{ video, caption, mimetype }`; áudio `{ audio, mimetype: 'audio/ogg; codecs=opus', ptt: true }`; documento `{ document, mimetype, fileName, caption }`; localização `{ location: { degreesLatitude, degreesLongitude, name, address } }`. Baixar = `downloadMediaMessage(midia.bruta, 'buffer', {})` da biblioteca.
  - Erros de upload/baixa da 360dialog seguem a regra atual de `definitivo` (4xx exceto 429).

- [ ] **Step 1: Testes** com `fetch` falso (como os existentes) e socket falso:
  - 360: imagem → 1ª chamada `/media` multipart com o mime; 2ª `/messages` com `{ type: 'image', image: { id: 'MEDIA1', caption: 'peça' } }`; documento leva `filename`; áudio sem `caption`; localização → corpo `type: 'location'` com os 4 campos; mídia sem anexo → `ErroEnvio` definitivo; `/media` 400 → definitivo, 500 → não definitivo.
  - 360 `baixarMidia({ tipo: 'imagem', id: 'MID1' })`: 1ª GET em `.../MID1`, 2ª GET na URL reescrita para `waba-v2.360dialog.io`, ambas com o cabeçalho da chave; devolve bytes e `content-type`; `content-length` > 100 MB → erro.
  - QR: `sendMessage` recebe os objetos acima para cada tipo (áudio com `ptt: true`).
- [ ] **Step 2: Rodar** → FAIL; **implementar**; rodar → PASS. Montar corpo com `montarCorpo(para, conteudo, idMidia?)`, mantendo o texto igual ao de hoje.
- [ ] **Step 3: Commit** `feat(whatsapp): envio e download de midia e localizacao nos provedores`.

### Task 6: Recebimento grava mídia e localização

**Files:**
- Modify: `lib/whatsapp/receber.ts`, `pages/api/webhooks/whatsapp/[token].ts` (o provedor preguiçoso também repassa `baixarMidia`)
- Test: `tests/receber.banco.test.ts`

**Interfaces:**
- Consumes: Task 1 (`salvarArquivo`), Task 4, Task 5 (`baixarMidia`).
- Produces: `gravarEntrada` grava `tipo` = `midia.tipo` (imagem/video/audio/documento/figurinha) ou `'localizacao'`; `texto` = `textoDaEntrada(msg)`; `arquivoId` quando o download deu certo (nome = `midia.nome` ou `<tipo>.<extensão do mime>`, `enviadoPorId: null`); `conteudo = { tipo: 'localizacao', localizacao }` para localização. Download falhou → grava sem `arquivoId` e registra `console.error('[receber] mídia indisponível', wamid)` sem dados do contato. `executarFluxo`/`decidirAcesso` continuam recebendo `msg.texto`.

- [ ] **Step 1: Testes** (provedor falso com `baixarMidia` contando chamadas; `PASTA_ARQUIVOS` temporária):
  - autorizado manda imagem → mensagem `tipo: 'imagem'`, `texto: 'peça'`, `arquivoId` preenchido, bytes no disco iguais;
  - **não autorizado na 360dialog** manda imagem → `baixarMidia` chamado 0 vezes, nenhuma linha em `Arquivo`, pasta vazia (recusa continua como hoje);
  - **não cadastrado no canal QR** → idem, e nenhuma mensagem;
  - `baixarMidia` rejeita → mensagem gravada com `texto: '[imagem]'`, `arquivoId: null`, e o fluxo/fila seguem (conversa existe, status como hoje);
  - localização → `tipo: 'localizacao'`, `texto: '📍 Obra'`, `conteudo.localizacao.latitude` correto;
  - mesmo wamid duas vezes → um só arquivo salvo (idempotência antes do download).
- [ ] **Step 2: Rodar** `npm run test:banco` → FAIL; **implementar** (baixar dentro de `gravarEntrada`, depois do upsert de contato, antes do `create` da mensagem; idempotência já é checada no início de `processarRecebida`); rodar → PASS.
- [ ] **Step 3: Commit** `feat(whatsapp): grava midia e localizacao recebidas`.

### Task 7: Fila e API de mensagens enviam arquivo e localização

**Files:**
- Modify: `lib/whatsapp/fila.ts`, `pages/api/conversas/[id]/mensagens.ts`, `components/chat/tipos.ts`
- Test: `tests/fila.banco.test.ts`, `tests/conversas.banco.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 4, 5.
- Produces:
  - `enfileirar` grava `tipo` (`conteudo.midia` / `'localizacao'` / `'texto'`), `texto = textoDaSaida(conteudo)`, `arquivoId` (mídia) e usa o mesmo texto em `ultimaMensagem`.
  - `enviarReservada`: mídia → carrega `Arquivo` e `lerArquivo`; arquivo ausente (linha ou disco) → `ERRO` definitivo "Arquivo não encontrado."; passa `anexo` ao provedor.
  - `POST /api/conversas/[id]/mensagens` corpo `{ texto?, interna?, arquivoId?, localizacao? }`: exatamente um entre texto / arquivo / localização (com arquivo, `texto` vira legenda, até 1024); nota interna só texto. Arquivo precisa ser da empresa, `enviadoPorId === ctx.usuario.id` e sem mensagem ligada → senão 400 "Arquivo inválido.". Monta `{ tipo: 'midia', midia: tipoWhatsApp(mime), arquivoId, legenda }` ou `{ tipo: 'localizacao', localizacao: validarLocalizacao(...) }`.
  - `camposMensagem` inclui `conteudo` e `arquivo: { select: { id, nome, mime, tamanho } }`; `MensagemChat` ganha `arquivo: ArquivoResumo | null` e `localizacao: Localizacao | null` (a rota mapeia `conteudo.localizacao` e não devolve `conteudo` cru).

- [ ] **Step 1: Testes.**
  - fila: mensagem de mídia → provedor falso recebe `anexo.dados` igual ao arquivo e `conteudo.tipo === 'midia'`; arquivo removido do disco → `ERRO` "Arquivo não encontrado." com `tentativas` 1 e sem `proximaTentativaEm`; localização → provedor recebe a localização; `ultimaMensagem` da conversa = `textoDaSaida`.
  - rota: arquivo de outro usuário → 400 "Arquivo inválido."; arquivo já usado → 400; `texto` + `localizacao` juntos → 400; localização inválida → 400 "Localização inválida."; envio de PDF válido → 201 com `tipo: 'documento'`, `arquivo.nome`; resposta nunca contém `caminho`.
- [ ] **Step 2: Rodar** → FAIL; **implementar**; rodar → PASS.
- [ ] **Step 3: Commit** `feat(chat): envio de arquivos e localizacao ao cliente`.

### Task 8: Chat interno com anexo e localização

**Files:**
- Modify: `pages/api/interno.ts`
- Test: `tests/interno.banco.test.ts` (novo)

**Interfaces:**
- Consumes: Tasks 1, 3, 4.
- Produces: `POST /api/interno` `{ destinatarioId, texto?, arquivoId?, localizacao? }` com as mesmas regras de exclusividade e de arquivo válido da Task 7; grava `tipo` (`categoria` do arquivo / `'localizacao'` / `'texto'`), `texto` (legenda, marcador ou `📍 ...`), `arquivoId`, `conteudo`. GET/POST devolvem `{ id, tipo, texto, remetenteId, criadoEm, remetente: { nome }, arquivo: ArquivoResumo | null, localizacao: Localizacao | null }`.

- [ ] **Step 1: Testes:** enviar imagem ao colega → GET do colega traz `arquivo`; `arquivoVisivel` para um terceiro → 404 (reaproveita Task 3); arquivo de outro usuário → 400; localização → `localizacao` no GET.
- [ ] **Step 2: Rodar** → FAIL; **implementar**; rodar → PASS.
- [ ] **Step 3: Commit** `feat(interno): anexos e localizacao no chat interno`.

### Task 9: Tela — compositor, gravador, localização e exibição

**Files:**
- Create: `lib/arquivosCliente.ts`, `components/chat/Compositor.tsx`, `components/chat/GravadorAudio.tsx`, `components/chat/ModalLocalizacao.tsx`, `components/chat/ConteudoMensagem.tsx`
- Modify: `components/chat/AreaConversa.tsx`, `components/chat/ChatInterno.tsx`, `components/Icones.tsx`

**Interfaces:**
- Consumes: rotas das Tasks 3, 7, 8; `lerCoordenadas`, `linkMapa` (Task 4).
- Produces:
  - `enviarArquivo(arquivo: Blob, nome: string, voz?: boolean): Promise<ArquivoResumo>` — `fetch` binário com `X-Nome-Arquivo`; recusa no cliente acima de 16 MB com a mesma mensagem do servidor.
  - `<Compositor cor placeholder desativado? aoEnviarTexto(texto) aoEnviarArquivo(arquivo: ArquivoResumo, legenda?: string) aoEnviarLocalizacao(l: Localizacao) />` — campo de texto + botões clipe, microfone, localização, enviar. Clipe abre seletor (`accept` com os tipos da Task 1); colar imagem (Ctrl+V) e arrastar arquivo sobre o compositor ou a área de mensagens (o componente pai passa `areaRef`) mostram uma prévia (miniatura ou nome + tamanho) com "Enviar" e "Cancelar"; o texto digitado vira legenda.
  - `<GravadorAudio aoConcluir(arquivo: ArquivoResumo) />` — `MediaRecorder` (`audio/webm;codecs=opus`, ou `audio/ogg;codecs=opus` no Firefox), cronômetro, cancelar, para sozinho em 5:00, prévia com player + Enviar/Descartar, sobe com `voz=true`. Sem `window.isSecureContext` ou sem `MediaRecorder`: botão desativado com dica "Gravar áudio exige HTTPS". Permissão negada → aviso "Permita o uso do microfone no navegador.".
  - `<ModalLocalizacao aberto aoFechar aoEnviar(l) />` — botão "Usar minha localização atual" (desativado com a mesma dica sem contexto seguro; timeout 15 s) e campos Latitude, Longitude (colar "lat, long" num deles preenche os dois via `lerCoordenadas`), Nome e Endereço opcionais.
  - `<ConteudoMensagem mensagem={{ tipo, texto, arquivo, localizacao }} minha />` — imagem (inclui figurinha): miniatura até 260 px de `/api/arquivos/<id>`, clique abre em tela cheia (fechar com Esc/clique fora); vídeo: `<video controls>`; áudio: `<audio controls>`; documento: ícone + nome + tamanho formatado + link de download; localização: nome/endereço, coordenadas e link "Abrir no mapa" (`target="_blank" rel="noopener noreferrer"`); tipo de mídia sem `arquivo` → texto + "mídia indisponível" em itálico; legenda abaixo da mídia quando não for o marcador.
- AreaConversa e ChatInterno passam a usar `Compositor` e `ConteudoMensagem` (cor de destaque: `cores.accent` no cliente, `cores.interno` no interno). Nota interna continua só texto.

- [ ] **Step 1: Implementar** os componentes acima seguindo o estilo inline e `useUi()` existentes.
- [ ] **Step 2: `tsc` e eslint** → limpos.
- [ ] **Step 3: Verificar no navegador** (`preview_start painel`, usuário do seed, tudo em `localhost`):
  - chat interno com outro usuário: enviar PNG pelo clipe, colar imagem, arrastar PDF, enviar localização digitada `-23.5505, -46.6333` → aparecem como miniatura/documento/cartão com link; abrir a imagem em tela cheia;
  - gravar áudio (se o pane não der microfone, conferir pelo menos que o botão existe e, em contexto seguro, pede permissão);
  - chat com cliente: conversa ATIVA com contato autorizado do seed → enviar PDF e localização; a mensagem aparece PENDENTE/ERRO com o motivo (sem WhatsApp conectado é esperado: "fora da janela" ou "desconectado");
  - console sem erros; tema claro e escuro legíveis; tela de celular (`resize_window mobile`).
  - Apagar as mensagens e arquivos criados no teste (linhas + disco).
- [ ] **Step 4: Commit** `feat(chat): botoes de anexo, audio e localizacao`.

### Task 10: Limpeza periódica e documentação

**Files:**
- Modify: `instrumentation.ts`, `docs/ROADMAP.md`
- Test: `tests/arquivos.banco.test.ts` (já cobre `limparArquivos`)

**Interfaces:**
- Consumes: `limparArquivos` (Task 1).
- Produces: `iniciarLimpezaArquivos()` em `lib/arquivos/armazenamento.ts` — `setInterval` de 1 h guardado em `globalThis.__limpezaArquivos` (um por processo), chamado em `register()`.

- [ ] **Step 1: Implementar** e chamar em `instrumentation.ts`.
- [ ] **Step 2: ROADMAP**: em Fase 2, marcar como entregue "mídias (imagem, vídeo, áudio como mensagem de voz, documento) e localização, enviadas e recebidas, nos dois provedores e no chat interno; arquivos em `PASTA_ARQUIVOS`, incluir no backup"; registrar que os endereços de mídia da 360dialog não foram testados contra a conta real.
- [ ] **Step 3: Suite completa** (`npm test`, `npm run test:banco`, `tsc`, eslint) → verde.
- [ ] **Step 4: Commit** `chore(arquivos): limpeza periodica e documentacao`.
