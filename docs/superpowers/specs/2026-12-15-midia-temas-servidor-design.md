# Mídia e localização no chat, temas e instalação em servidor — desenho

Data: 2026-12-15. Status: aguardando aprovação.

## Intenção

O painel FutureChat atende instaladores pelo WhatsApp e tem um chat interno entre colegas. Hoje os dois chats só aceitam texto. Isso trava o atendimento real, onde o instalador manda foto da peça, áudio explicando o problema, PDF de orçamento e localização da obra.

O pedido do usuário tem três partes independentes, feitas nesta ordem, cada uma com o seu plano:

1. **Mídia e localização**: anexos, áudio e localização, enviados e recebidos, no chat com cliente e no chat interno.
2. **Temas**: mais temas visuais, escolhidos por usuário, com um padrão definido pela empresa.
3. **Servidor**: pacote para instalar o painel num servidor, na nuvem ou no local, atendendo várias empresas com configurações independentes (opção A escolhida pelo usuário: um servidor, várias empresas dentro dele).

## Como está hoje

- Mídia recebida pelo WhatsApp não é baixada. A mensagem é gravada com texto marcador "[imagem]", "[áudio]" etc. (`lib/whatsapp/webhook.ts`, `lib/whatsapp/qrcode/converter.ts`). `MensagemEntrada.tipo` é `texto | escolha | midia | outro`; localização cai em `outro`.
- `Mensagem` já tem `tipo` (texto, imagem, audio, video, documento, localizacao...) e `midiaUrl`, sem uso para mídia.
- `ConteudoSaida` só tem `{ tipo: 'texto' }`. A fila (`lib/whatsapp/fila.ts`) e os dois provedores (`lib/whatsapp/provedor.ts`: 360dialog e QR Code/Baileys) só enviam texto.
- `MensagemInterna` só tem `texto`.
- Tema: claro/escuro em `localStorage` (`components/ui.tsx`, `criarCores(temaEscuro)`).
- O painel já é multiempresa (`empresaId` em tudo, `rota()` em `lib/api.ts`). O app do Windows (`desktop/`) já aceita trocar o endereço do servidor. Docker Compose está no roteiro (fase 4), não existe.

## Metas

### Parte 1 — Mídia e localização

**Enviar (operador, nos dois chats):**
- Botão de **anexo** (clipe): imagem (jpg, png, webp), vídeo (mp4), documento (pdf, docx, xlsx, txt, zip...). Limite **16 MB** por arquivo, que é o limite de mídia do WhatsApp para a maioria dos tipos (documento até 100 MB no WhatsApp, mas o painel fixa 16 MB para todos por simplicidade). Legenda opcional usando o texto já digitado. Também aceitar colar imagem (Ctrl+V) e arrastar arquivo para a área do chat.
- Botão de **áudio** (microfone): grava pelo navegador, mostra tempo e botão de cancelar; ao parar, prévia com player e botões Enviar/Descartar. Limite de 5 minutos.
- Botão de **localização**: duas formas — "Minha localização atual" (geolocalização do navegador, exige HTTPS ou localhost) e "Digitar coordenadas/endereço" (latitude, longitude, nome e endereço opcionais). Para o cliente, chega como pin de localização do WhatsApp.

**Receber e exibir:**
- Mídia recebida do WhatsApp é **baixada e guardada** no servidor, e a mensagem aponta para ela.
- Imagem: miniatura clicável que abre em tamanho grande. Vídeo: player. Áudio: player embutido. Documento: ícone, nome, tamanho e botão de baixar. Figurinha: tratada como imagem.
- Localização recebida: nome/endereço (se vier), coordenadas e link "Abrir no mapa" (Google Maps por coordenadas, em nova aba). Sem mapa embutido (evita dependência de serviço de mapas e chave).
- Se o download falhar, a mensagem continua aparecendo com o marcador atual ("[imagem]") e o aviso "mídia indisponível".

**Bot / fluxo:** mídia e localização recebidas durante o fluxo do bot são gravadas e exibidas, mas o motor do fluxo continua tratando-as como hoje (só texto e escolhas conduzem o fluxo). Nenhuma mudança no `lib/fluxo/`.

### Parte 2 — Temas

- 8 temas: **Claro** (atual), **Escuro** (atual), **Azul-marinho**, **Verde**, **Grafite**, **Roxo** (combina com a cor de destaque atual do chat interno), **Sépia/Conforto** (contraste baixo para longas jornadas) e **Alto contraste** (acessibilidade).
- Cada tema define o mesmo conjunto de cores que `criarCores` já devolve (fundos, textos, bordas, balões, destaque). O tema escuro/claro deixa de ser booleano.
- Escolha **por usuário**, salva no banco (acompanha a pessoa entre computadores e no app do Windows), em um seletor com prévia no menu do usuário.
- O administrador da empresa define o **tema padrão da empresa**, usado por quem ainda não escolheu.
- A tela de login usa o padrão do navegador (claro), porque ainda não se sabe a empresa.

### Parte 3 — Servidor (nuvem ou local)

- **Docker Compose** com: painel (Next.js em modo produção), PostgreSQL, Caddy (proxy reverso com HTTPS automático via Let's Encrypt quando houver domínio; certificado próprio `tls internal` na rede interna quando não houver — ver "Decisões do Claude após a revisão") e um serviço de backup.
- O mesmo pacote serve na nuvem (VPS Linux) e no local (servidor Linux ou Windows com Docker Desktop).
- Configuração por um único arquivo `.env` de produção (domínio, senhas, CHAVE_MESTRA, pasta de arquivos), com modelo comentado.
- Volumes persistentes: banco, arquivos de mídia, sessões do WhatsApp QR, certificados.
- Migrações do banco aplicadas automaticamente ao subir (`prisma migrate deploy`), nunca `migrate reset`.
- Backup diário do banco (`pg_dump`) e dos arquivos de mídia, com retenção configurável (padrão 14 dias), numa pasta montada que pode apontar para outro disco.
- Primeiro acesso: o comando de instalação cria o super administrador a partir do `.env`; as empresas são criadas pelo painel (o que já existe).
- Guia de instalação em português, passo a passo, em `docs/INSTALACAO.md`: nuvem, servidor local, atualização, backup e restauração.
- `iniciar-painel.cmd` continua sendo o modo de desenvolvimento na máquina local.

## Não-metas

- Sem armazenamento S3/MinIO agora (o módulo de armazenamento deixa a troca preparada).
- Sem mapa embutido no chat; sem busca de endereço por geocodificação.
- Sem envio de mídia pelo bot/fluxo (só o operador envia).
- Sem templates (HSM) de mídia; mídia segue a regra da janela de 24h que já vale para texto.
- Sem instalação nativa no Windows sem Docker (fica para quando aparecer a necessidade).
- Sem instalações separadas por cliente (opções B e C descartadas pelo usuário).
- Sem editor de tema livre (cores personalizadas por empresa); só os temas prontos.

## Anti-metas (falhas mesmo que "funcione")

- Arquivo de uma empresa acessível por usuário de outra empresa, ou por quem não tem acesso àquela conversa, ou por link sem sessão.
- Mídia de contato **não cadastrado** sendo baixada ou guardada. A verificação de acesso acontece **antes** de qualquer download; quem é recusado/ignorado continua sem nada gravado (regra já vigente no canal QR).
- Áudio chegando ao cliente como arquivo para baixar em vez de mensagem de voz.
- Instalação que apaga ou recria o banco em atualização.
- Segredos (CHAVE_MESTRA, chaves de API, credenciais de canal) impressos em logs do Docker ou enviados ao front.
- Tema que deixa algum texto ilegível (contraste insuficiente) em telas existentes.

## Restrições

- Next 16 (pages router) — ler `node_modules/next/dist/docs/` antes de escrever rotas de upload/download (limite de corpo, streaming).
- Multiempresa: todo arquivo é gravado e lido sob `empresaId`; a rota de download confere sessão, empresa e acesso à conversa (mesma regra de `lib/conversas.ts`) ou participação na conversa interna.
- Áudio: o navegador grava em webm/opus (Chrome/Edge); o WhatsApp só reproduz como mensagem de voz em **ogg/opus**. O servidor converte com **ffmpeg** embutido via pacote npm (`ffmpeg-static`), sem instalação manual, inclusive no Docker.
- Tipos aceitos validados no servidor pelo conteúdo do arquivo (assinatura), não só pela extensão. Nomes de arquivo nunca usados como caminho no disco (arquivo salvo com nome gerado; nome original guardado no banco).
- Arquivos servidos com `Content-Disposition` adequado e `X-Content-Type-Options: nosniff`; HTML/SVG nunca servidos inline.
- 360dialog: envio de mídia por upload prévio (`/media`) ou link; recebimento obtém a URL da mídia pelo ID e baixa com a chave do canal. Baileys: `downloadMediaMessage` e `sendMessage` com `image/video/audio(ptt)/document/location`.
- Testes: `npm test` (unitários), `npm run test:banco`, `tsc --noEmit`, eslint — todos verdes ao fim de cada plano.
- Tudo em português (textos de tela, mensagens de erro, documentação).

## Abordagens consideradas

**Armazenamento dos arquivos**
- *Disco do servidor (escolhida)*: pasta configurável (`PASTA_ARQUIVOS`, padrão `.arquivos/` em desenvolvimento, volume no Docker), separada por empresa. Simples, igual na nuvem e no local; backup = banco + pasta. Um único módulo (`lib/arquivos/`) com interface salvar/ler/remover, para trocar por S3 depois sem mexer no chat.
- *S3/MinIO já*: melhor para vários servidores ou grande volume, mas acrescenta um serviço a instalar e configurar sem necessidade atual.

**Instalação**
- *Docker Compose (escolhida)*: um arquivo sobe tudo; mesmo pacote para nuvem e local; atualização com um comando.
- *Nativa no Windows*: atende quem não pode usar Docker, mas é mais trabalho de manter e não serve para nuvem.
- *As duas*: cobre tudo, dobra o trabalho. Adiada.

**Servidor multiempresa**
- *A — um servidor, várias empresas (escolhida pelo usuário)*: já suportado pelo modelo de dados; falta o pacote de instalação.
- *B — instalação separada por cliente* e *C — app do Windows com vários servidores*: descartadas.

## Decisões de como construir (tomadas na conversa)

- Disco do servidor para arquivos, atrás de um módulo trocável.
- Docker Compose com Caddy (HTTPS automático) e backup diário.
- ffmpeg embutido para converter áudio para ogg/opus.
- Ordem: mídia e localização → temas → servidor, um plano por parte.

## Decisões do Claude após a revisão (corrigíveis)

- **HTTPS sem domínio:** o modo recomendado continua sendo domínio + HTTPS público (como no ROADMAP), que também é o que permite à 360dialog alcançar o webhook. Sem domínio (só rede interna), o Caddy usa certificado próprio (`tls internal`) em vez de HTTP simples, porque microfone e geolocalização só funcionam em HTTPS; o guia explica como instalar o certificado raiz nos PCs, e o app do Windows aceita o certificado do servidor configurado. Se mesmo assim a página abrir sem contexto seguro, os botões de áudio e "Minha localização atual" ficam desativados com a explicação; anexos e localização digitada continuam funcionando. Instalação só na rede interna atende apenas o canal QR (testes).
- **Canal QR em produção:** continua só para testes. O compose deixa `WHATSAPP_QRCODE` vazio por padrão; o volume de sessões existe para quem ligar em teste. A Parte 1 implementa e testa mídia nos dois provedores, porque é pelo QR que o usuário testa hoje.
- **Retenção de mídia:** arquivos ficam enquanto a mensagem existir; sem cota por empresa. Ao apagar conversa, contato ou empresa (cascata no banco), os arquivos correspondentes são removidos do disco. Uploads não enviados somem após 24h. Os 14 dias de retenção valem para as cópias de backup, não para os arquivos.
- **Mídia do chat interno:** só remetente e destinatário abrem, a mesma regra do texto interno hoje. Supervisor e super admin não têm acesso extra.
- **Instalação em produção:** um script de inicialização próprio, idempotente, cria só o super administrador a partir do `.env` (se ainda não existir) e nunca cria a empresa nem os usuários de demonstração. `prisma/seed.mjs` continua sendo só de desenvolvimento.

## Deixado ao construtor (decisões do Claude, corrigíveis)

- Modelo de dados exato para mídia: provavelmente uma tabela `Arquivo` (empresaId, nome original, tipo MIME, tamanho, caminho interno, criadoEm) referenciada por `Mensagem` e `MensagemInterna`, mais campos de localização (`conteudo` JSON já existe em `Mensagem`; `MensagemInterna` ganha `tipo`, `arquivoId` e `conteudo`).
- Formato exato de `ConteudoSaida` para imagem, vídeo, áudio, documento e localização.
- Quando a fila baixa/sobe a mídia (no envio pela fila, com as retentativas já existentes).
- Limpeza de arquivos órfãos (upload feito e não enviado) após 24h.
- Paleta exata de cada tema e onde fica o seletor; campo `tema` em `Usuario` e `temaPadrao` em `Empresa`.
- Imagem do Docker (Node LTS slim), usuário não-root, healthcheck, nomes dos serviços e volumes.
