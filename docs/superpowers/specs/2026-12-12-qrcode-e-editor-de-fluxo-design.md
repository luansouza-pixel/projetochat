# Conexão por QR Code (testes) e editor de fluxo funcional — desenho

Data: 12/12/2026 · Aprovado pelo usuário ("Aprovo, siga com B") · Continua o desenho
`2026-12-12-whatsapp-sankhya-orcamentos-design.md` (substitui a §5.6 "editor v1").

## 1. Intenção

O usuário quer **testar o bot de ponta a ponta com um WhatsApp comum**, sem esperar a 360dialog, e
**montar no painel um fluxo que o bot execute de verdade** nas conversas do WhatsApp. Hoje a tela
"Fluxo do Bot" é só um simulador de 4 etapas fixas + um passo de IA (Gemini), e nada dela roda no
WhatsApp; depois que o acesso é liberado, a conversa vai direto para a fila.

Sucesso = o usuário conecta um WhatsApp pelo QR Code, cria/edita um fluxo no painel, publica, manda
mensagem de outro celular (número cadastrado) e recebe o fluxo, até ser transferido a um atendente.

## 2. Objetivos, não objetivos, antiobjetivos

Objetivos
- Canal "WhatsApp comum (QR Code) — só testes", ligado por variável de ambiente.
- Editor de passos com ramificações (opção B), simulador usando o mesmo motor do WhatsApp.
- Motor de fluxo executado entre a liberação do acesso e a fila de atendimento.

Não objetivos (ficam para depois)
- Passos do Sankhya (consulta de produto, estoque, carrinho, meus orçamentos) — Plano Sankhya;
  entram como novos tipos de passo no mesmo formato.
- Mensagens interativas (botões/listas do WhatsApp), mídia de saída, templates.
- Canvas visual (opção C) — pode ser construído depois sobre o mesmo formato de definição.
- Passo de IA. O passo Gemini sai do fluxo (pode inventar preço/estoque); volta quando puder
  consultar dados reais.

Antiobjetivos (seria falha mesmo funcionando)
- Amigos/família do número conectado receberem resposta automática ou terem mensagens gravadas.
- O canal QR Code ser usado em produção sem querer.
- Um fluxo publicado quebrado prender o instalador (sem saída, laço infinito).
- Qualquer coisa sair para número sem acesso (as regras do Plano 1 continuam valendo).

## 3. Restrições

- Next 16 (pages router), Prisma 6, PostgreSQL, multiempresa por `empresaId`, rotas com `rota()`.
- Node 26 local; biblioteca **Baileys** (`baileys` 7.x, ESM, sem navegador). No pages router as
  dependências não são empacotadas por padrão (`bundlePagesRouterDependencies` desligado), então o
  Node carrega o pacote direto.
- Painel roda em **uma instância** (mesma premissa da fila e da trava por remetente).
- WhatsApp pode banir número que usa automação não oficial: aviso explícito na tela.

## 4. Abordagens consideradas

- **A) Fluxo fixo configurável** (o que a §5.6 previa): roteiro pronto, admin edita textos/opções.
  Rápido, mas não cria caminhos novos.
- **B) Editor de passos com ramificações** — ESCOLHIDA pelo usuário. Passos de tipos prontos; cada
  opção de menu aponta para o próximo passo. Cria qualquer roteiro sem canvas; o modelo do instalador
  vem pronto; tipos do Sankhya entram depois.
- **C) Canvas visual** (caixas e setas): mais trabalho, mais fácil criar fluxo quebrado; possível
  depois sobre o formato do B.

QR Code: Baileys dentro do painel (escolhido) vs. whatsapp-web.js (precisa de Chromium/Puppeteer,
pesado) vs. servidor externo (Evolution API/WAHA, exige Docker). Baileys é o único que roda dentro do
processo atual sem dependências pesadas.

## 5. Desenho — QR Code (Plano 2)

### 5.1 Canal
- Novo valor `WHATSAPP_QRCODE` em `ProvedorCanal` (migração aditiva).
- Só aparece/funciona com `WHATSAPP_QRCODE=1` no `.env` (desligado por padrão). Sem a variável:
  criar canal desse tipo → 400; conectar → 400; canais existentes desse tipo não conectam.
- O admin cadastra o canal com nome, número e filial, como os demais (sem credenciais).

### 5.2 Conexão
- Configurações → Canais → botão **Conectar** (só em canal QR Code) abre janela com o QR Code
  (atualiza sozinho), o estado (Aguardando leitura / Conectado como +55… / Desconectado / Erro) e o
  aviso de risco de banimento + "use um chip secundário; produção continua na 360dialog".
- **Desconectar** encerra a sessão no WhatsApp (logout) e apaga a pasta da sessão.
- Sessão em `.whatsapp-sessao/canal-<id>/` (fora do git). Ao subir o painel, canais QR Code com
  sessão salva reconectam sozinhos. Queda de conexão → reconexão automática com espera crescente;
  "deslogado pelo celular" → apaga a sessão e marca DESCONECTADO.
- `Canal.status` acompanha: PENDENTE (aguardando QR), CONECTADO, DESCONECTADO, ERRO.
- Número conectado diferente do cadastrado: mostra aviso na janela (não altera o cadastro).

### 5.3 Recebimento
- Mensagens novas (`messages.upsert` do tipo notify) viram `MensagemEntrada` e seguem o mesmo
  `receberMensagem` do Plano 1 (cadastro, código, fila, janela de 24h, idempotência pelo id).
- Ignorados sem gravar nada: grupos, status/broadcast, canais (newsletter), mensagens enviadas pelo
  próprio número (fromMe), mensagens de protocolo e reações.
- Remetente identificado por LID: usar o telefone alternativo que a biblioteca entrega; sem telefone,
  ignora.
- **Proteção do número pessoal:** neste canal, número **não cadastrado ou desativado é ignorado em
  silêncio** — sem recusa, sem evento, sem contato gravado.
- Status de entrega (`messages.update`: servidor/entregue/lida/erro) → `aplicarStatus`.

### 5.4 Envio
- `provedorDoCanal` devolve, para canal QR Code, um provedor que envia pelo socket conectado
  (`sendMessage` com texto) e devolve o id da mensagem como `wamid`.
- Canal não conectado → `ErroEnvio` temporário (a fila tenta de novo com o backoff do Plano 1).
- Destino: `<telefone>@s.whatsapp.net`, usando o telefone como o WhatsApp entregou.

## 6. Desenho — Fluxo (Plano 3)

### 6.1 Formato
`Fluxo.definicao` (publicado) e novo `Fluxo.rascunho` (Json?) + `Fluxo.publicadoEm` (DateTime?):

```
Definicao = { inicio: string, passos: Passo[] }
Passo (todos têm id e nome) =
  mensagem   { texto, proximo }
  menu       { texto, opcoes: [{ id, rotulo, proximo }] }
  pergunta   { texto, variavel, proximo }
  transferir { texto?, destino: { tipo: 'departamento', departamentoId } | { tipo: 'vendedor' } }
  horario    { dias: number[] (0=dom…6=sáb), inicio: 'HH:MM', fim: 'HH:MM', dentro, fora }
  encerrar   { texto }
```

### 6.2 Motor (função pura, usada no WhatsApp e no simulador)
`avancar(definicao, estado | null, entrada, contexto) → { estado, saidas: string[], acao? }`
- Sem estado, versão diferente da publicada, ou parado há mais de **30 min** → começa no `inicio`;
  a mensagem que disparou não é tratada como resposta.
- Passos automáticos (mensagem, horário) andam sozinhos até um passo que espera resposta (menu,
  pergunta) ou um final (transferir, encerrar). Mais de 20 passos automáticos seguidos → transfere
  (proteção contra laço).
- Menu: aceita o número da opção ou o rótulo (sem diferenciar maiúsculas/acentos). Texto enviado =
  texto do passo + lista "1 - rótulo". Resposta inválida → "Não entendi. Responda com o número de uma
  das opções." + menu de novo; **2 inválidas seguidas → "Vou chamar um atendente para te ajudar."**
  e transfere para o departamento padrão.
- Pergunta: guarda o texto em `variaveis[variavel]` (mídia sem texto conta como inválida).
- "menu" (em qualquer passo) volta ao início.
- Textos aceitam `{nome}` (cadastro), `{vendedor}` (vendedor do cadastro) e `{variavel}` das perguntas.
- Horário em America/Sao_Paulo.
- `acao`: `transferir` (com destino) ou `encerrar`.

### 6.3 Execução no WhatsApp
- Em `receberMensagem`, quando o acesso está liberado (ou acabou de ser ativado, depois do texto de
  ativação) e a conversa está **no BOT**: se o canal tem fluxo ativo **publicado**, o motor roda; as
  saídas entram na fila (origem BOT) e o estado vai para `Conversa.fluxoEstado`
  (`{ fluxoId, versao, passo, variaveis, erros, atualizadoEm }`). Sem fluxo → comportamento atual
  (direto para a fila).
- Transferir para departamento → FILA com o departamento. Para o vendedor → FILA com
  `operadorId` = vendedor do cadastro (ele vê pela regra de visibilidade) e departamento padrão;
  cadastro sem vendedor → departamento padrão. Nota de sistema com o resumo das respostas
  (variáveis) para o atendente.
- Encerrar → FINALIZADO com nota. Próxima mensagem abre conversa nova e o fluxo recomeça.
- Conversa em FILA/ATIVO não passa pelo fluxo.

### 6.4 Tela (Configurações → Fluxo do Bot)
```
[Fluxo: Atendimento ao instalador ▼] [+ Novo fluxo]  Publicado v3 · alterações não publicadas
┌ Passos ─────────────┐┌ Menu principal ──────────────────┐┌ Simulador ──────┐
│ ★1 Boas-vindas      ││ Texto: Olá {nome}! Escolha:      ││ Bot: Olá João!  │
│ 2 Horário           ││ 1 Fazer orçamento → Pergunta     ││  1 Orçamento    │
│ 3 Menu principal  ◀ ││ 2 Falar c/ vendedor → Transferir ││ Você: 1         │
│ + Adicionar passo   ││ + opção                          ││ [digite...]     │
└─────────────────────┘└──────────────────────────────────┘└─────────────────┘
                [Salvar rascunho]  [Publicar]   [Excluir fluxo]
```
- Simulador roda o motor sobre o **rascunho** no navegador (com `{nome}` = "Instalador Teste").
- Publicar valida e mostra a lista de problemas: início existe; ids únicos; todo "próximo"/opção
  aponta para passo existente; menu com 1–9 opções; pergunta com nome de variável válido; departamento
  existe; horário válido; nenhum ciclo só de passos automáticos.
- Excluir passo referenciado: confirmação avisando quem aponta para ele (as referências ficam vazias e
  a publicação acusa).
- Canal escolhe o fluxo no formulário do canal (campo já existe no banco).
- "+ Novo fluxo" cria a partir do **modelo do instalador**: boas-vindas → horário (seg–sex 08:00–18:00,
  sáb 08:00–12:00) → menu (1 Fazer orçamento: pergunta "Quais produtos e quantidades?" → transfere ao
  vendedor; 2 Falar com vendedor → transfere ao vendedor; 3 Lojas e horário → mensagem → menu); fora
  do horário → mensagem "Estamos fora do horário…" → transfere ao departamento padrão (atendido no
  próximo expediente).
- Permissão `config.fluxos` (já existe). Auditoria em criar/salvar/publicar/excluir.
- Removidos: `lib/fluxoEngine.ts` e `pages/api/bot.ts` (Gemini), sem uso depois da troca.

## 7. Ordem

Plano 2 (QR Code) primeiro — é com ele que o fluxo é testado de verdade; depois Plano 3 (fluxo).

## 8. Deixado para o construtor

- Nomes internos de arquivos/funções além dos citados; layout fino da tela seguindo `components/ui`.
- Tempo de espera da reconexão (crescente, com teto).
- Logger silencioso para a biblioteca.
- Como o QR vira imagem (pacote `qrcode`, data URL gerada no servidor).

## 9. Decisões do construtor (calls)

- Desconhecido no canal QR Code: nada gravado (nem EventoBot) — privacidade de terceiros.
- Janela de 24h mantida no canal QR Code para espelhar produção.
- Simulador no navegador (motor puro), sem rota de API.
- Transferência ao vendedor usa `operadorId` na FILA em vez de status novo.
