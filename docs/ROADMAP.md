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

- **Entregue (Plano 3, dez/2026 — `docs/superpowers/plans/2026-12-12-plano-3-editor-de-fluxo.md`):** editor de fluxo por passos em Configurações → Fluxo do Bot (mensagem, menu, pergunta, transferir, horário de atendimento, encerrar), com rascunho, simulador e publicação validada; cada canal escolhe o seu fluxo no formulário do canal. O motor fica em `lib/fluxo/` e substituiu o `lib/fluxoEngine.ts` fixo. **Pendente:** passos de condição, assistente IA nas conversas do WhatsApp (Plano 7) e criar pedido.
- **Entregue (dez/2026): integração com o ERP** em Configurações → Integração ERP (`lib/erp/`, tabela `IntegracaoErp`). Consulta **ao vivo** (com cache curto configurável) de produto, quantidade disponível e preço nas tabelas **PSD, PSCF 30% e PSCF 50%** (lista editável). Dois tipos de conexão: **Sankhya** (gateway com token + appkey, gateway OAuth ou servidor direto; consulta SQL editável pelo serviço `DbExplorerSP.executeQuery`, colunas `CODIGO, NOME, UNIDADE, ESTOQUE, PRECO_<tabela>`) e **API REST** (URL com `{busca}`, autenticação Bearer/Basic/cabeçalho e mapeamento dos campos por caminho). Botão "Testar" usa o que está na tela sem salvar; segredos cifrados com a CHAVE_MESTRA. Usada por: tela **Estoque** no menu principal (permissão `produtos.ver`), passo **Consulta de produto** do fluxo (a tabela de preço exibida é escolhida no passo; ERP fora do ar → avisa e passa ao departamento padrão, nunca mostra dado inventado) e simulador do fluxo (consulta de verdade). O texto procurado entra no SQL só com letras, números e `- . /`. O Sankhya nunca foi testado contra um servidor real nesta máquina: conferir login e SQL no primeiro uso.
- **Entregue (Plano 5, dez/2026 — `docs/superpowers/plans/2026-12-15-plano-5-sankhya-produtos-orcamentos.md`): produtos e orçamentos do Sankhya pelo WhatsApp.**
  - **Conexão OAuth no formato da collection do Postman:** login com client ID/secret em Basic Auth + `X-Token` (se recusado, tenta uma vez com ID/secret no corpo); chamadas seguintes com `Bearer` + `X-Token`; token renovado antes de vencer. Mensagens de erro nunca mostram segredo, X-Token ou token de acesso.
  - **"Testar" com diagnóstico** (Integração ERP): login, consulta SQL (`DbExplorerSP`), serviços de leitura (`CRUDServiceProvider.loadRecords`) e parâmetros do orçamento, cada um com ✓/✗. Sem busca, só confere a conexão.
  - **Leitura com alternativa automática:** usa o SQL; se o Sankhya recusar o `DbExplorerSP` por permissão, passa a ler por `loadRecords` (Produto, Estoque, TabelaPreco/Excecao — preço só nas tabelas com o campo **CODTAB** preenchido) e lembra disso por 1 h. Modo também pode ser fixado em "Só SQL" ou "Só serviços".
  - **Estoque por filial:** colunas `ESTOQUE_<CODEMP>` no SQL (ou o Estoque por CODEMP nos serviços) aparecem por filial, com o nome da filial do painel cujo **código** é o CODEMP; "Filiais com estoque exibido" escolhe quais. O preço da consulta aparece como **"Preço de referência"** (o orçamento usa a tabela do parceiro no Sankhya).
  - **Parceiro inativo/bloqueado no Sankhya** (número com `codParc`): nenhum dado do ERP sai; o bot manda a recusa padrão e passa a conversa à equipe com nota interna. Resultado guardado por 10 min.
  - **Consulta de produto no bot:** vários resultados → lista numerada; um → detalhe com as opções **Adicionar ao orçamento** (se o passo apontar para um passo de orçamento), **Nova consulta** e **Menu**.
  - **Passo "Orçamento"** (`lib/orcamento/conversa.ts`): buscar → escolher → quantidade (avisa se passar do estoque) → adicionar outro / finalizar / ver itens / cancelar → nome e telefone do cliente → resumo (sem preço: "calculado pela sua tabela no Sankhya") → **Confirmar** grava com `CACSP.incluirNota` **sem VLRUNIT** na TOP de orçamento (ou de teste), com parceiro, vendedor (CODVEND do usuário), empresa (código da filial do número ou "empresa padrão"), tipo de negociação, natureza e centro de resultado configurados. O total que vale é o devolvido pelo Sankhya; o PDF (`lib/orcamento/pdf.ts`, pdfkit) vai como documento no WhatsApp. "Confirmar" repetido ou falha no meio não duplica a nota (reserva no banco + marca `FutureChat #<id>` na observação). Carrinho fica salvo (até 30 itens) e é retomado na próxima conversa. Erro do Sankhya → vendedor com nota interna.
  - **Passo "Meus orçamentos":** últimos 5 enviados do número, com **Reenviar PDF** e **Quero fechar pedido** (vendedor com o nº do orçamento na nota).
  - **Modo de teste** (ligado por padrão): orçamentos vão para a **TOP de teste** e só números marcados como **testador** (Números autorizados) usam o passo. **Simulador** do fluxo nunca grava nada.
  - **Tela Orçamentos** no menu principal (permissão `orcamentos.ver`, já no perfil Supervisor): filtros por situação, instalador e período, detalhe com itens e "Abrir PDF", selo TESTE e a lista de notas de teste para o TI apagar no Sankhya. Usuário com filiais restritas vê só orçamentos de números dessas filiais.
  - **Modelo de fluxo novo** ("+ Novo fluxo"): menu com Consultar produto, Fazer orçamento, Meus orçamentos, Falar com vendedor e Lojas e horário.
  - **Não validado contra o Sankhya real:** a documentação oficial exige login de desenvolvedor; os formatos de `loadRecords` e `incluirNota` seguem o formato público conhecido. **Valide com o modo de teste antes de liberar:**
    1. Integração ERP → Sankhya → "Gateway Sankhya (OAuth)" → cadastre X-Token, Client ID e Client secret (você mesmo, na tela) → **Testar** e confira as 4 linhas.
    2. Preencha a **TOP de teste**, a empresa padrão (ou o código das filiais = CODEMP), tipo de negociação e natureza; em Usuários, o **CODVEND** dos vendedores.
    3. Em Números autorizados, coloque o `codParc` do seu número de teste e marque **Testador de orçamento**.
    4. Publique um fluxo com o passo Orçamento e faça um orçamento pelo WhatsApp; confira a nota no Sankhya (itens, preços, TOP) e o PDF.
    5. Ajustes conferidos: preencha a **TOP de orçamento** e desligue o **Modo de teste**. As notas de teste aparecem na tela Orçamentos para o TI apagar.
- **Entregue (Plano 6, dez/2026 — `docs/superpowers/plans/2026-12-21-plano-6-erp-estoque-assistente.md`):**
  - **Integração ERP discreta:** só o **administrador da plataforma** (super admin) vê e altera os dados de conexão (credenciais, SQL, TOPs, códigos), recolhidos em **"Avançado"**. Os demais veem o status (Conectado / Com problema / Desligada), o erro em linguagem simples e **Testar conexão** (testa o que está gravado, sem a resposta crua). A regra vale no servidor: `PUT` e teste com dados da tela dão 403 para quem não é super admin.
  - **Estoque:** filtro por filial e uma coluna por filial, atalhos das últimas 8 buscas (no navegador) e **"+ Orçamento"**: monta um orçamento em nome de um instalador (número com CODPARC) e grava no Sankhya pelas mesmas regras do WhatsApp (modo de teste/testador, parceiro ativo conferido na hora, 30 itens). Instalador com orçamento aberto pelo WhatsApp é recusado.
  - **Orçamentos:** cartões do mês (enviados, com erro, em montagem, total enviado), busca por cliente e **Reenviar PDF ao instalador** (precisa de conversa de WhatsApp e da permissão de responder conversas).
  - **Assistente de produtos** em Mensagens (permissão `produtos.ver`): texto livre interpretado pelo **Gemini** (plano gratuito; `GEMINI_API_KEY`, modelo em `GEMINI_MODELO`, padrão `gemini-flash-lite-latest`), que consulta o ERP pela ferramenta `buscar_produtos` e nunca inventa preço ou estoque. Sem Gemini (sem chave, cota, fora do ar) responde no **modo simples** (busca direta). Vai ao Google só o texto digitado e os dados de produto; nada é gravado. Limite de 20 perguntas por minuto por usuário. O motor (`lib/assistente/`) não depende da tela: o **Plano 7** liga o assistente às conversas do WhatsApp.
  - Falta de permissão ou queda do ERP agora respondem com a mensagem (400), não "Erro interno".
- **Entregue (Plano 7, dez/2026 — `docs/superpowers/plans/2026-12-28-plano-7-assistente-whatsapp.md`): Assistente de IA no WhatsApp**
  - Passo **"Assistente de IA"** no Fluxo do bot: o instalador escreve livremente; o Gemini devolve só a intenção e o texto a buscar. Preço (tabela do estado da filial), estoque e todos os textos saem do sistema.
  - **Liga/desliga por número** em Números autorizados (começa desligado); desligado, o número segue por outro caminho do fluxo.
  - Vão ao Google só as últimas 5 mensagens digitadas pelo cliente no passo. Sem Gemini, o texto vira busca direta. Limite de 10 mensagens por minuto por número. Pediu uma pessoa, ou não entendeu duas vezes: fila.
  - **Antes de abrir para todos os clientes:** usar o plano pago do Gemini (no gratuito o Google pode usar os textos para melhorar os produtos dele).
- **Entregue (redesenho do atendimento, dez/2026 — `docs/superpowers/specs/2026-12-29-redesenho-atendimento-design.md`):**
  - **Aparência:** cores em `lib/tema.ts` (claro e escuro, com teste de contraste), fonte Inter servida pelo próprio painel, sombras e estados em `styles/globals.css`.
  - **Lista de conversas:** abas com número colorido quando há pendência, selo do WhatsApp e situação real (Bot ativo, Humano, Na fila, Aguardando orçamento). Conversas do bot agora aparecem em Ativos.
  - **Ctrl + K** em qualquer tela: consulta código, nome, preço e saldo no ERP.
  - **Conversa:** copiar protocolo, Pausar/Retomar bot, transferir também do bot e da fila; botões Produto (texto com o preço da tabela do cliente, para revisar), Orçamento PDF (só os já gravados) e Respostas.
  - **Respostas rápidas:** `/` no campo de mensagem; cadastro em Configurações → WhatsApp e chats.
- **Entregue (orçamentos no painel, dez/2026 — `docs/superpowers/specs/2026-12-29-orcamentos-no-painel-design.md`):** substitui a tela Estoque e o "+ Orçamento" do Plano 6.
  - **Novo orçamento** (em Orçamentos ou pelo botão "Criar orçamento" da conversa): busca com foto, saldo por filial e preço; escolhe instalador e tabela (a UF da filial define MT ou PA). O preço é conferido no ERP ao salvar e fica congelado. Fica só no painel (status `SALVO`): nada é gravado no Sankhya.
  - **Situação** (`Orcamento.situacao`): Pendente, Atendido e Cancelado, marcada à mão por enquanto; a integração com o ERP vem depois. **Enviar por mensagem** vai a um contato cadastrado que já tenha conversa.
  - **PDF** com logo, endereço e telefone do instalador (cadastro em Números autorizados), fotos dos itens, preço unitário e total.
  - **Fotos dos produtos** vêm do Sankhya por `GET /api/erp/imagem` (guardadas em memória por 6 h) e entram com o texto no campo de mensagem.
  - `orcamentos.ver` agora também cria e envia; Administrador, Supervisor e Operador padrão ganharam a permissão.
- **Canal QR Code (testes):** quem escreve sem cadastro aparece em Mensagens só com nome e telefone (memória do painel, 24 h, sem resposta e sem gravar), com **Cadastrar e atender** ou **Ignorar** (permissão `acesso.autorizados`). A lista de canais mostra a conexão real.
- **Menu de Configurações reorganizado (dez/2026):** grupos **Conta**, **Empresa** (empresas, filiais, usuários, perfis, departamentos), **WhatsApp e chats** (canais, números autorizados, fluxo do bot) e **Integrações** (ERP) — `lib/menuConfiguracoes.ts`.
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
