# Plano 6 — ERP discreto, Estoque, Orçamentos e Assistente de produtos

Data: 2026-12-21. Aprovado pelo usuário na conversa ("está bom assim").

## Intenção

O usuário já tem a conexão com o Sankhya funcionando (em outra pasta) e quer:

1. Que a tela de conexão com o ERP **esconda os dados de conexão** de quem não administra a plataforma.
2. Telas de **Estoque** e **Orçamentos** mais úteis no dia a dia.
3. Um **bot de autoresposta na área de chats** para consultar produtos conversando.

## Objetivos

### 1. Integração ERP discreta
- Usuário que **não é super admin** (mesmo com `integracoes.gerenciar`) vê só um cartão de status:
  "Conectado ao Sankhya" / "Desligada" / "Com problema", hora do último teste, a mensagem de erro **traduzida** e o botão **Testar** (testa a configuração gravada, sem campos).
- Os campos de conexão, o SQL, os modos, as TOPs, os códigos e a resposta crua do ERP ficam numa seção **"Avançado"**, fechada por padrão e mostrada só ao super admin.
- O esconder vale **no servidor**:
  - o GET devolve a versão reduzida para quem não é super admin;
  - o PUT e o teste com dados da tela são recusados (403) para quem não é super admin;
  - o teste com a configuração gravada continua liberado para `integracoes.gerenciar`.
- Erro em linguagem simples (`erroAmigavel`):
  - "Acesso negado ao serviço … para o usuario: N - NOME" vira "O usuário da API no Sankhya (NOME) não tem permissão para ler <entidade>. Peça ao TI do Sankhya para liberar." O nome e o código do usuário da API não são segredo.
  - Timeout ou rede vira "O Sankhya não respondeu. Tente de novo em alguns minutos."
  - Login recusado vira "O Sankhya recusou o login da API. Confira as credenciais com o administrador."
  - Qualquer outro erro passa como está (já sem segredos).

### 2. Estoque
- **Filtro por filial**: uma seleção "Todas" ou uma filial com código. Ela mostra a coluna de estoque daquela filial (`estoquePorFilial`).
- **Colunas por filial**: quando há mais de uma filial no resultado, a tabela ganha uma coluna por filial, além do "Disponível" total.
- **Histórico das últimas buscas**: até 8 termos, guardados no navegador (localStorage, por usuário). Viram botões que refazem a busca.
- **Adicionar ao orçamento**: botão em cada produto, para quem tem `orcamentos.ver`. Abre um painel lateral **"Orçamento em montagem"**:
  - escolher o instalador entre os números autorizados com `codParc`;
  - a quantidade de cada item;
  - nome e telefone do cliente (opcionais);
  - **Gravar no Sankhya**.
- Reusa `abrirCarrinho` (com `conversaId: null`), `adicionarItem`, `removerItem`, `cancelarCarrinho` e `confirmarOrcamento`, e gera o PDF com `gerarPdfDoOrcamento`.
- Valem as mesmas regras do WhatsApp:
  - parceiro conferido sem cache (inativo ou desconhecido bloqueia);
  - em modo de teste, só instalador marcado como testador;
  - limite de 30 itens.
- O orçamento gravado aparece em Orçamentos.

### 3. Orçamentos
- **Cartões de resumo** no topo, sobre o mês corrente (fuso de São Paulo) e respeitando a visibilidade do usuário (`whereOrcamentosVisiveis`): Enviados, Com erro, Em montagem e Total enviado (R$).
- **Busca por cliente**: filtro `cliente`, que busca no nome do cliente sem diferenciar maiúsculas.
- **Reenviar PDF ao instalador**: no detalhe de um orçamento ENVIADO que tem conversa, um botão põe o PDF na fila de envio da conversa (`enfileirar`, origem OPERADOR).
  - Sem conversa ou sem PDF: o botão fica desabilitado, com explicação.
  - A janela de 24 h e o canal valem como para qualquer envio.

### 4. Assistente de produtos (em Mensagens)
- Um item fixo **"Assistente de produtos"** no topo da lista de conversas, nas abas Ativos e Fila, para quem tem `produtos.ver`.
- Abre um chat no lugar da conversa: o usuário escreve em texto livre ("tem cabo pp 2x1,5?", "preço do 12345") e o assistente responde.
- Motor:
  - **Gemini**, plano gratuito, pela API REST `generateContent` com *function calling*;
  - a ferramenta `buscar_produtos(busca)` chama `consultarErp` da empresa do usuário;
  - até 3 chamadas de ferramenta por mensagem;
  - resposta curta em português, só com dados vindos da ferramenta (instrução de sistema: não inventar preço nem estoque).
- **Sem Gemini** (sem chave, cota esgotada, erro): o assistente cai no modo direto e usa a mensagem como texto de busca. Mostra a lista de produtos com "(modo simples: IA indisponível)".
- **Sem histórico no banco**: o navegador mantém a conversa da sessão e envia as últimas 10 mensagens a cada pedido. Nada é gravado; é só um assistente da equipe.
- Os produtos encontrados aparecem também como **cartões** abaixo da resposta: código, nome, disponível e preços. A tabela é a mesma do Estoque.
- O que vai para o Google: o texto digitado e os dados de produto devolvidos pela ferramenta. Nunca credenciais, telefones ou dados de clientes.
- Limite de **20 pedidos por minuto por usuário**, em memória.
- Chave em `GEMINI_API_KEY` (já existe no `.env`); modelo em `GEMINI_MODELO` (padrão `gemini-flash-lite-latest`). A chave nunca vai ao navegador nem a log.

## Não-objetivos (desta rodada)
- Ligar o assistente nas conversas do WhatsApp com clientes. Decisão minha:
  - o desenho aprovado dizia que o assistente "fica pronto para responder os clientes do WhatsApp depois";
  - o motor (`lib/assistente/`) é escrito sem depender da tela, para servir a esse passo depois;
  - o liga/desliga por número fica para o Plano 7, porque mexe na regra de "só números cadastrados recebem informação comercial" e merece desenho próprio.
- Temas e Docker (Partes 2 e 3 do desenho anterior).
- Guardar histórico do assistente.

## Restrições
- Next 16 (pages router). Ler `node_modules/next/dist/docs/` antes de escrever código Next.
- Não mostrar nem registrar segredos (credenciais do ERP, `GEMINI_API_KEY`, `CHAVE_MESTRA`).
- TDD: teste que falha antes de cada mudança de comportamento. Testes de banco em `DATABASE_URL_TESTE`.
- Nada destrutivo no banco. Este plano **não precisa de migração**.
- Copy em português do Brasil.

## Abordagens consideradas
- **Assistente com Gemini + ferramenta de busca (escolhida)**: entende texto livre e responde com dados reais; o modo direto cobre a falta de IA.
- Só o fluxo de botões já existente, dentro do chat: previsível, mas não entende texto livre, que é o que o usuário pediu ("consultar por conversa").
- Gemini sem ferramenta, com o catálogo no prompt: inviável (catálogo grande, preço muda) e com risco de inventar valores.

## Deixado ao implementador
- Layout exato dos cartões e do painel lateral, seguindo `components/ui.tsx`.
- Texto exato das mensagens que não foram fixadas acima.
