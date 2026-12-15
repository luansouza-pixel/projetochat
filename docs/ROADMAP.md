# FutureChat — Arquitetura e Roadmap

Decisões tomadas (dez/2026):

| Tema | Decisão |
|---|---|
| Hospedagem | Servidor interno da empresa, exposto à internet por domínio + proxy reverso com HTTPS |
| Fluxos | Builder próprio dentro do painel (sem N8N) |
| Estoque | A aplicação secundária envia produtos/estoque para uma API do painel, autenticada por chave |
| Multiempresa | Empresa → Filiais → Números de WhatsApp; usuários com perfil, filiais e departamentos |

## Visão geral

```
            Internet (HTTPS)
                  │
       ┌──────────▼──────────┐
       │  Proxy reverso       │  Nginx/Caddy: TLS, domínio, limite de upload
       └──────────┬──────────┘
                  │
       ┌──────────▼──────────┐      ┌───────────────────────┐
       │  Next.js (painel +   │◄────►│  PostgreSQL           │
       │  API + webhooks)     │      │  (dados de todas as   │
       └──┬───────────┬──────┘      │  empresas, isolados   │
          │           │             │  por empresaId)       │
          │           │             └───────────────────────┘
   360dialog/Meta   App secundária ──► /api/integracao/*  (chave de API)
   (webhooks e envio)   (estoque)
                  │
       ┌──────────▼──────────┐
       │  Worker (fase 2)     │  fila de envio, retentativas, backups agendados
       └─────────────────────┘
```

**Isolamento entre empresas:** toda tabela de negócio tem `empresaId` e toda rota passa por `rota()` em `lib/api.ts`, que carrega a sessão e filtra pela empresa da sessão. Filiais e departamentos do usuário restringem ainda mais o que ele vê (`lib/conversas.ts`).

**Permissões:** catálogo único em `lib/permissoes.ts`. Perfis (Administrador, Supervisor, Operador + perfis personalizados) guardam listas de permissões. Ninguém pode conceder uma permissão que não tem (`lib/escalonamento.ts`). O super admin da plataforma cria empresas e alterna entre elas.

## Fase 1 — Fundação ✅ (esta entrega)

- Banco multiempresa completo (`prisma/schema.prisma`): empresas, filiais, canais, usuários, perfis, departamentos, sessões, contatos, conversas, mensagens, chat interno, fluxos, catálogo, estoque, pedidos, chaves de API, sincronizações e auditoria.
- Login com sessão em cookie httpOnly (hash scrypt, sessões revogáveis no banco, limite de tentativas), `proxy.ts` redirecionando quem não está logado.
- APIs reais com permissões: empresas, filiais, canais (credenciais nunca voltam ao front), usuários, perfis, departamentos, conversas (assumir/transferir/finalizar, notas internas), mensagens, contatos/histórico, chat interno, supervisão, troca de senha.
- Front dividido em componentes (`components/`), sem dados fixos; menus e botões aparecem conforme as permissões.
- Tela de Supervisão com indicadores em tempo real (fila, ativos, espera média, equipe).
- Auditoria de ações administrativas.

## Fase 2 — WhatsApp oficial (360dialog / Meta Cloud)

**Entregue (Plano 1, dez/2026 — `docs/superpowers/plans/2026-12-12-plano-1-canal-whatsapp-e-acesso.md`):** webhook `POST /api/webhooks/whatsapp/[token]` (idempotente pelo wamid), fila de saída com retentativas e janela de 24h (`lib/whatsapp/fila.ts`, iniciada em `instrumentation.ts`), envio de texto pela 360dialog, status de entrega, credenciais dos canais cifradas (`CHAVE_MESTRA`), e controle de acesso por números autorizados com código de ativação (Configurações → Números autorizados). Nada sai para número desativado ou que ainda não ativou, e as mensagens de cada conversa saem em ordem. O webhook só aceita chamadas com o cabeçalho secreto do canal, cadastrado na 360dialog pelo botão "Registrar na 360dialog" (Configurações → Canais → Webhook; exige `URL_PUBLICA` no .env). O chat mostra o status de entrega e o motivo das falhas. Testes: `npm test` e `npm run test:banco`. **Pendente desta fase:** mensagens interativas, templates, SSE.

**Entregue (Plano 4, dez/2026 — `docs/superpowers/plans/2026-12-15-plano-4-midia-e-localizacao.md`): mídia e localização** no chat com cliente (360dialog e QR Code) e no chat interno. Botões de **anexo** (imagem, vídeo, PDF, Office, zip, txt/csv; também colar imagem e arrastar arquivo; limite 16 MB), **áudio** gravado no navegador e convertido no servidor para ogg/opus (chega como mensagem de voz; ffmpeg embutido pelo pacote `ffmpeg-static`) e **localização** (posição atual do navegador ou coordenadas digitadas/coladas). O que o cliente manda (foto, áudio, vídeo, documento, figurinha, localização) é baixado **só depois** da verificação de acesso e aparece no chat (miniatura, player, documento para baixar, cartão com "Abrir no mapa"). Arquivos em disco sob `PASTA_ARQUIVOS/<empresa>/<uuid>` (`lib/arquivos/`, tabela `Arquivo`), tipo conferido pelo conteúdo (HTML/SVG/executáveis recusados), download por `/api/arquivos/[id]` só para quem vê a conversa (no interno, só remetente e destinatário). Anexo não enviado some em 24h; arquivos de conversas/empresas apagadas saem na limpeza de hora em hora. **Inclua `PASTA_ARQUIVOS` no backup.** Gravar áudio e usar a localização atual exigem HTTPS (ou localhost). Os endereços de mídia da 360dialog (`/media` e download pelo id) seguem a documentação, mas **não foram testados contra a conta real**: conferir no primeiro envio e recebimento.

**Entregue (Plano 2, dez/2026 — `docs/superpowers/plans/2026-12-12-plano-2-conexao-qrcode.md`), só para testes:** provedor "WhatsApp comum (QR Code)" (biblioteca Baileys), ligado por `WHATSAPP_QRCODE=1` no .env. Conecta lendo o QR Code em Configurações → Canais → Conectar. Contatos não cadastrados são ignorados sem gravar nada. Não use em produção: o WhatsApp pode bloquear o número.

O banco precisa estar em **UTF8** (mensagens trazem emojis). O Postgres local criado antes desta entrega nasceu em WIN1252: recrie o `.banco-local` para desenvolver com emojis.

- `POST /api/webhooks/whatsapp/[token]`: recebe mensagens e status; cria/acha contato, abre conversa (status BOT se o canal tem fluxo, senão FILA), grava mídia.
- Envio: fila de saída (tabela + worker) que chama a 360dialog (`D360-API-KEY`) ou a Graph API da Meta; atualiza `status` com os webhooks de entrega/leitura; retentativas.
- Janela de 24h e envio de templates (HSM) aprovados.
- ~~Mídias (imagem, áudio, documento) com armazenamento local~~ (Plano 4); S3 compatível (MinIO) fica para quando houver vários servidores.
- Criptografia das credenciais dos canais em repouso (chave mestra no .env).
- Tempo real no painel com Server-Sent Events no lugar do polling.

## Fase 3 — Builder de fluxo e e-commerce

- **Entregue (Plano 3, dez/2026 — `docs/superpowers/plans/2026-12-12-plano-3-editor-de-fluxo.md`):** editor de fluxo por passos em Configurações → Fluxo do Bot (mensagem, menu, pergunta, transferir, horário de atendimento, encerrar), com rascunho, simulador e publicação validada; cada canal escolhe o seu fluxo no formulário do canal. O motor fica em `lib/fluxo/` e substituiu o `lib/fluxoEngine.ts` fixo. **Pendente:** passos de condição, agente IA e criar pedido.
- **Entregue (dez/2026): integração com o ERP** em Configurações → Integração ERP (`lib/erp/`, tabela `IntegracaoErp`). Consulta **ao vivo** (com cache curto configurável) de produto, quantidade disponível e preço nas tabelas **PSD, PSCF 30% e PSCF 50%** (lista editável). Dois tipos de conexão: **Sankhya** (gateway com token + appkey, gateway OAuth ou servidor direto; consulta SQL editável pelo serviço `DbExplorerSP.executeQuery`, colunas `CODIGO, NOME, UNIDADE, ESTOQUE, PRECO_<tabela>`) e **API REST** (URL com `{busca}`, autenticação Bearer/Basic/cabeçalho e mapeamento dos campos por caminho). Botão "Testar" usa o que está na tela sem salvar; segredos cifrados com a CHAVE_MESTRA. Usada por: tela **Estoque** no menu principal (permissão `produtos.ver`), passo **Consulta de produto** do fluxo (a tabela de preço exibida é escolhida no passo; ERP fora do ar → avisa e passa ao departamento padrão, nunca mostra dado inventado) e simulador do fluxo (consulta de verdade). O texto procurado entra no SQL só com letras, números e `- . /`. O Sankhya nunca foi testado contra um servidor real nesta máquina: conferir login e SQL no primeiro uso.
- API para a aplicação secundária (`/api/integracao/produtos`, `/api/integracao/estoque`): carga em lote com upsert por SKU e código de filial, validação linha a linha, registro em `Sincronizacao` (aceitos/rejeitados/erros) e tela de conferência.
- Catálogo no painel: produtos, categorias, preço, saldo por filial (quantidade − reservado = disponível).
- Bot e operador consultam disponibilidade na filial do cliente; carrinho e pedido pela conversa; reserva de estoque; link/pix de pagamento (gateway a definir).
- Respostas rápidas, etiquetas, horário de atendimento, mensagens automáticas de ausência.

## Fase 4 — BI, backup e operação

- Relatórios/BI: volume por canal/filial/departamento, TMA, TME, SLA, ranking de operadores, funil de vendas pelo WhatsApp, produtos mais pedidos; exportação CSV/Excel; tabelas agregadas diárias.
- Backup: `pg_dump` agendado (diário + retenção), cópia para outro disco/servidor, tela de status e restauração testada; backup das mídias.
- Implantação no servidor interno: Docker Compose (app, Postgres, worker, MinIO), proxy reverso com HTTPS (Let's Encrypt), monitoramento e logs.
- Pesquisa de satisfação pós-atendimento, LGPD (exportar/anonimizar contato), 2FA para administradores.

## Aplicativo (desktop e navegador)

O painel pode ser instalado de duas formas, pelo botão **Instalar aplicativo** no menu lateral:

- **App para Windows** (`desktop/`, Electron — mesma tecnologia do app do Claude): janela própria, ícone na bandeja ao lado do relógio (fechar a janela só esconde), notificações do Windows, opção "Iniciar com o Windows", menu escondido (tecla Alt) e tela de "servidor fora do ar" com reconexão automática. O endereço do servidor vem de `desktop/config-padrao.json` e pode ser trocado em *bandeja → Configurar servidor...*.
- **Atalho pelo navegador (PWA)**: manifest + service worker (`public/manifest.json`, `public/sw.js`); Chrome/Edge oferecem "Instalar", e no celular "Adicionar à tela inicial". Instalação pelo navegador exige HTTPS (ou localhost).

Gerar uma nova versão (antes, ajuste o servidor em `desktop/config-padrao.json`):

```powershell
cd desktop
npm install
.\gerar-instalador.ps1   # cria desktop\dist\FutureChat-Windows.zip e copia para public\downloads
```

O padrão é **.zip** porque máquinas corporativas com política de bloqueio (AppLocker/antivírus) negam a execução de instaladores sem assinatura — foi o caso da máquina de desenvolvimento. O usuário extrai a pasta e abre `FutureChat.exe`; na primeira execução o app cria os atalhos na Área de Trabalho e no Menu Iniciar. Em máquinas sem esse bloqueio, `npm run dist:instalador` gera o instalador `.exe` (NSIS). Nenhum dos dois é assinado digitalmente: o SmartScreen mostra "Editor desconhecido" (Mais informações → Executar assim mesmo). Para distribuir em larga escala, use um certificado de assinatura de código ou peça ao TI para liberar/distribuir o app.

## Como rodar (desenvolvimento)

```powershell
copy .env.example .env   # e preencha DATABASE_URL e as senhas do seed
npm install
npx prisma migrate reset # recria o banco do zero com a migration da fundação e roda o seed
npm run dev
```

Entre com o super admin definido em `SEED_ADMIN_EMAIL`/`SEED_ADMIN_SENHA`, ou com os usuários da empresa de demonstração (`admin@`, `ana@` e `carlos@techcorp.local`, senha `SEED_DEMO_SENHA`) para ver como as permissões mudam o painel.
