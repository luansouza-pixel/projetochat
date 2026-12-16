# Sankhya: consulta automática de produtos e orçamentos pelo bot — desenho

Data: 2026-12-15. Status: aguardando aprovação.
Base: `docs/superpowers/specs/2026-12-12-whatsapp-sankhya-orcamentos-design.md` (§5.4, §5.5, §5.7), recortado por esta conversa.

## Intenção

Instaladores cadastrados consultam produtos e montam orçamentos pelo WhatsApp sem depender do vendedor. O painel se conecta ao Sankhya pela API oficial (OAuth, conforme a collection do Postman testada pelo usuário), com as credenciais protegidas, e o bot responde sozinho às consultas de itens e grava os orçamentos no Sankhya.

Por quê: tirar do vendedor o trabalho repetitivo de consultar estoque e montar orçamento simples, e dar velocidade ao instalador na frente do cliente. Por se tratar do ERP da empresa, nenhum dado de acesso pode vazar e nenhum dado do ERP pode chegar a quem não está autorizado.

## O que já existe

- Configurações → Integração ERP (`lib/erp/`, tabela `IntegracaoErp`): Sankhya em três modos (gateway token+appkey, **OAuth**, servidor direto), credenciais cifradas com a CHAVE_MESTRA, nunca devolvidas ao front; botão "Testar"; consulta por SQL (`DbExplorerSP.executeQuery`) com colunas `CODIGO, NOME, UNIDADE, ESTOQUE, PRECO_<tabela>`; cache curto.
- Passo de fluxo **Consulta de produto** (`consulta_produto`): pergunta código/nome, responde preço da tabela escolhida no passo e quantidade disponível; ERP fora do ar → avisa e transfere ao departamento padrão.
- `NumeroAutorizado.codParc` (CODPARC do instalador no Sankhya), `vendedorId`, `filialId`; `Filial.codigo`.
- Menus do bot em texto numerado (funcionam nos dois provedores).
- Plano 4 (em execução noutra sessão) entrega envio de documento pelo WhatsApp e o módulo de arquivos (`lib/arquivos/`), usados aqui para o PDF.

## A collection do usuário

- Login: `POST https://api.sankhya.com.br/authenticate`, `grant_type=client_credentials`, **Client ID e Client Secret em Basic Auth**, cabeçalho `X-Token`. Resposta com `access_token` (e `expires_in`).
- Chamadas seguintes: `Authorization: Bearer <access_token>` + `X-Token`.
- O modo OAuth do painel hoje manda ID/secret no corpo e **não** manda `X-Token` nas chamadas seguintes: ajustar para o formato da collection.
- O arquivo da collection guarda segredos em texto aberto: o usuário é orientado a cadastrar os valores no painel e guardar/apagar o arquivo. O Claude não digita os segredos na tela.

## Metas

1. **Conexão OAuth no formato da collection** (Basic + X-Token no login, Bearer + X-Token nas chamadas), com renovação do token antes de expirar.
2. **Diagnóstico no "Testar"**: informa se o login funcionou e quais caminhos de leitura a conta libera (SQL via `DbExplorerSP` e/ou serviços padrão de leitura), e se a inclusão de nota está configurada.
3. **Leitura de produtos com alternativa automática**: usa a consulta SQL quando liberada; se o Sankhya recusar o `DbExplorerSP` por permissão, usa os serviços padrão de leitura (`CRUDServiceProvider.loadRecords` nas entidades de Produto, Estoque e Excecao de preço). O resultado é o mesmo para o bot.
4. **Consulta de produto pelo bot** (evolução do passo existente):
   - busca por código ou parte do nome, só produtos ativos; até 10 resultados em lista numerada; 1 resultado → mostra direto;
   - detalhe: nome, código, unidade, preço na tabela configurada no passo, **estoque por filial** (estoque − reservado por empresa/local, pelas filiais marcadas como exibidas) e total;
   - opções: "Adicionar ao orçamento", "Nova consulta", "Menu".
5. **Orçamento pelo WhatsApp** (novo tipo de passo `orcamento`):
   - carrinho: buscar → escolher → quantidade → "Adicionar outro / Finalizar / Cancelar"; avisa (sem bloquear) quando a quantidade passa do estoque somado;
   - finalizar: nome do cliente final (obrigatório), telefone do cliente final (opcional) → resumo com itens e quantidades (sem preço; ver "Decisões do usuário após a revisão") → "Confirmar";
   - confirmar: grava no Sankhya com `CACSP.incluirNota` na TOP de orçamento configurada, parceiro = `codParc` do número, vendedor = vendedor do número (código do vendedor no Sankhya), tipo de negociação, natureza e centro de resultado configurados; o **total devolvido pelo Sankhya é o que vale**;
   - gera o PDF no painel e envia como documento: "Orçamento nº <NUNOTA> válido até <data>. Encaminhe ao seu cliente.";
   - carrinho fica salvo na conversa; ao voltar depois de expirar, o bot pergunta se continua o orçamento em aberto.
6. **Meus orçamentos** (novo tipo de passo `meus_orcamentos`): últimos 5 do número, com "Reenviar PDF" e "Quero fechar pedido" (transfere ao vendedor do número, ou ao departamento padrão, com o nº do orçamento numa nota interna).
7. **Espelho local** `Orcamento` / `OrcamentoItem` (como §5.7 do desenho base): status `RASCUNHO`, `ENVIADO`, `ERRO`, `CONVERTIDO`, `EXPIRADO`, `CANCELADO`; PDF guardado como `Arquivo`.
8. **Tela de orçamentos** no painel: lista com filtros (instalador, período, status), detalhe com itens e acesso ao PDF.
9. **Parâmetros na tela Integração ERP**: TOP de orçamento, tipo de negociação, natureza, centro de resultado, validade (dias), filiais exibidas (código da empresa/local no Sankhya = `Filial.codigo`), código do vendedor no Sankhya por usuário vendedor.
10. **Instalador inativo no Sankhya**: antes de mostrar qualquer dado do ERP, o parceiro (`codParc`) precisa estar ativo no Sankhya; inativo/bloqueado → tratado como não autorizado (mensagem fixa, nenhum dado). Resultado guardado em cache curto.

## Não-metas

- Financeiro (títulos, boletos), pedidos e notas fiscais — decisão do usuário: só produtos e orçamentos agora.
- Converter orçamento em pedido pelo bot (o vendedor converte no Sankhya).
- Rotina de `situacaoOrcamentos` / BI de conversão (fica para o plano de BI; o status `CONVERTIDO` existe no modelo, mas nada o preenche neste plano).
- Relatório formatado do próprio Sankhya como PDF.
- Prazo de chegada de produto sem estoque (fonte ainda não definida).
- Mensagens interativas (listas/botões nativos do WhatsApp): o bot continua em texto numerado.

## Anti-metas

- Client Secret, X-Token, token de acesso ou senha em log, resposta de API, tela ou mensagem de erro.
- Texto digitado pelo instalador entrando cru em SQL (continua a limpeza atual: letras, números e `- . /`).
- Dado do ERP para número não autorizado, desativado, que não ativou ou cujo parceiro está inativo no Sankhya.
- PDF enviado sem `NUNOTA` (orçamento que falhou no Sankhya nunca vira documento).
- Preço/total "inventado" pelo painel diferente do Sankhya no PDF: o PDF usa os valores devolvidos pelo Sankhya.
- Orçamento duplicado no Sankhya por clique/mensagem repetida ("Confirmar" duas vezes, reenvio do webhook).

## Restrições

- Credenciais continuam em `IntegracaoErp.credenciais`, cifradas com a CHAVE_MESTRA; `X-Token` usa a chave `token` existente, Client ID/Secret as chaves `clientId`/`clientSecret`.
- Toda chamada ao Sankhya sai do servidor; timeout e uma nova tentativa em erro de rede, como hoje (`lib/erp/http.ts`).
- O envio do PDF depende do Plano 4 (documento pelo WhatsApp e `lib/arquivos`). Este plano começa depois do Plano 4 integrado.
- A janela de 24h do WhatsApp vale para o PDF como para qualquer mensagem (o instalador acabou de falar, então está dentro).
- O Sankhya nunca foi chamado desta máquina: a primeira validação real é o usuário cadastrar as credenciais e clicar em "Testar". Os formatos de `CACSP.incluirNota` e `loadRecords` seguem a documentação pública do Sankhya e devem ser conferidos no primeiro uso.
- Testes automáticos com Sankhya falso (fetch simulado), como os testes atuais de `lib/erp`.

## Abordagens consideradas (escolhidas na conversa)

**Leitura de produto, preço e estoque**
- *SQL com alternativa automática (escolhida)*: SQL quando `DbExplorerSP` estiver liberado (uma chamada, ajustável na tela); serviços padrão de leitura quando não estiver.
- *Só SQL*: depende de permissão que apps OAuth às vezes não têm.
- *Só serviços padrão*: funciona sempre, mas várias chamadas por consulta e menos flexível.

**Gravação do orçamento**
- *`CACSP.incluirNota` (escolhida)*: serviço clássico; aplica as regras da TOP e devolve NUNOTA e totais calculados pelo Sankhya.
- *`DatasetSP.save` em CabecalhoNota/ItemNota*: mais flexível, mas pula regras da TOP; risco de nota inconsistente.

**PDF**
- *Gerado pelo painel (escolhida)*: logo e dados da filial, nº, data, validade, instalador, cliente final, itens, totais do Sankhya, observação "preços e disponibilidade sujeitos a confirmação".
- *Relatório do Sankhya*: cara oficial, mas exige relatório cadastrado/liberado e varia por instalação.

## Decisões do Claude após a revisão (corrigíveis)

- **Empresa e filiais:** `Filial.codigo` = CODEMP no Sankhya. O estoque de cada filial soma todos os locais (CODLOCAL) daquela empresa. A nota de orçamento sai pela CODEMP da filial do número (`NumeroAutorizado.filialId`); se o número não tiver filial, usa a "empresa padrão do orçamento" configurada na tela.
- **Número sem `codParc`:** a consulta de produto continua funcionando como hoje (nenhum usuário perde acesso). Orçamento exige `codParc`: sem ele, o bot explica e oferece falar com o vendedor. A checagem de parceiro ativo no Sankhya (meta 10) só bloqueia quando há `codParc` e o Sankhya diz inativo/bloqueado.
- **Vendedor sem código no Sankhya:** o orçamento vai sem CODVEND (o Sankhya aplica o padrão do parceiro/TOP).
- **Tabelas de preço na alternativa sem SQL:** cada tabela cadastrada na tela (PSD, PSCF 30%...) ganha o campo "código da tabela no Sankhya (CODTAB)"; a leitura usa a versão vigente (maior NUTAB com DTVIGOR ≤ hoje), a mesma regra do SQL padrão.

## Decisões do usuário após a revisão

- **Preço do orçamento = regra do Sankhya.** O painel não envia VLRUNIT no `incluirNota`; o Sankhya aplica a tabela do parceiro/TOP. Consequências: o resumo antes de "Confirmar" mostra itens e quantidades sem total ("os preços são calculados pela sua tabela no Sankhya ao confirmar"); depois da inclusão, o bot mostra os totais devolvidos pelo Sankhya e envia o PDF com eles. A consulta de produto continua mostrando o preço da tabela do passo, com o aviso "preço de referência; o orçamento usa a sua tabela".
- **Só existe a base real do Sankhya.** Entra um **modo de teste** na tela Integração ERP: com ele ligado, o orçamento é gravado numa **TOP de teste** indicada pelo usuário (separada da TOP de orçamento) e só números marcados como "testador" podem usar o passo de orçamento. O usuário valida e depois desliga. Limpeza das notas de teste no Sankhya fica com o usuário/TI (o painel lista os NUNOTA de teste para facilitar).

## Deixado ao construtor (decisões do Claude, corrigíveis)

- Biblioteca de PDF (preferir uma sem binário nativo, ex.: `pdfkit` ou `pdf-lib`).
- Formato exato do SQL padrão por filial (colunas `ESTOQUE_<codigo da filial>` ou consulta separada de estoque) e das entidades usadas no `loadRecords`.
- Onde fica o código do vendedor no Sankhya (campo em `Usuario` ou em `NumeroAutorizado`).
- Chave de idempotência do orçamento (ex.: id do orçamento local enviado em observação/campo da nota e conferido antes de reenviar).
- Textos do bot (editáveis nos passos, com padrões em português).
- Layout da tela de orçamentos, seguindo as telas existentes.
