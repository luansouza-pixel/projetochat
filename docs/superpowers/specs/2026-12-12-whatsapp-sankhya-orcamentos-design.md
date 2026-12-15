# WhatsApp + Sankhya: consultas e orçamentos para instaladores — Design

Data: 2026-12-12 · Status: rascunho para aprovação

## 1. Intenção e porquê

Um número de WhatsApp dedicado (API oficial, 360dialog) onde **instaladores cadastrados** consultam produtos, preço, estoque de todas as filiais e prazos direto do **Sankhya**, e geram **orçamentos** para repassar ao cliente final. Quando precisarem, são encaminhados a um vendedor. Tudo fica registrado para um **BI mensal** por instalador e cliente final.

Por quê (leitura do pedido): tirar do vendedor o trabalho repetitivo de consultar estoque e montar orçamento simples, dar autonomia e velocidade ao instalador no momento em que ele está com o cliente, e enxergar quem pede orçamento demais sem converter.

Quem usa:
- **Instalador / cliente cadastrado** — só pelo WhatsApp.
- **Vendedor** — atende pelo painel FutureChat quando a conversa é transferida; converte orçamento em pedido no Sankhya.
- **Gestor / administrador** — cadastra números autorizados, edita o fluxo, acompanha o BI.

## 2. Objetivos, não-objetivos, anti-objetivos

**Objetivos**
1. Acesso somente para números cadastrados e confirmados.
2. Consulta de produto por código ou nome: preço de tabela do ERP, estoque por filial, prazo de pedido/chegada.
3. Orçamento montado pelo WhatsApp, **gravado no Sankhya como nota de orçamento** e devolvido em PDF pronto para encaminhar.
4. Encaminhamento ao vendedor do parceiro (ou fila de Vendas) dentro do painel existente.
5. Fluxo de conversa editável no painel (textos e opções do menu).
6. BI mensal de consultas, orçamentos e conversão por instalador e cliente final.

**Não-objetivos (v1)**
- Pagamento, checkout, Pix, reserva de estoque.
- Cliente final conversando com o bot (ele recebe o PDF do instalador).
- Agente de IA em texto livre (pode entrar depois; o motor já prevê o nó).
- Editor visual de fluxo com arrastar e soltar (o roadmap Fase 3 cobre isso; v1 edita textos/opções).
- Suporte a MessageBird na v1 — o código isola o provedor para que seja possível depois.

**Anti-objetivos (falha mesmo que "funcione")**
- Qualquer preço, estoque ou dado do ERP chegando a um número não autorizado.
- O bot criando pedido de venda ou reserva no Sankhya sem passar por um vendedor.
- Derrubar ou deixar lento o Sankhya por excesso de consultas.
- Fluxo tão longo que o instalador desista e ligue para o vendedor ("digite 1, digite 2...").

## 3. Restrições

- **Projeto existente**: FutureChat (Next.js 16, *pages router*, Prisma 6 + PostgreSQL, multiempresa por `empresaId`, rotas via `rota()` em `lib/api.ts`, permissões em `lib/permissoes.ts`). Ler `node_modules/next/dist/docs/` antes de código novo (AGENTS.md).
- **Hospedagem**: servidor interno exposto por HTTPS via proxy reverso (ROADMAP).
- **WhatsApp oficial**: janela de 24h; fora dela só templates aprovados. Mensagens interativas (lista até 10 itens, até 3 botões), envio de documento (PDF).
- **Sankhya**: acesso via API (Gateway Sankhya: login com token/appkey + usuário de integração; serviços `mge/service.sbr`). Precisa de um usuário de integração com permissão de leitura de produtos/estoque/preço/parceiros e de **inclusão de nota** na TOP de orçamento.
- **Máquina de desenvolvimento**: node/git fora do PATH (ver memória do projeto); Postgres local via `npm run db:local`.

## 4. Abordagens consideradas

| | Abordagem | Troca | Decisão |
|---|---|---|---|
| A | **Módulo dentro do FutureChat** (webhook WhatsApp, cliente Sankhya, BI no mesmo Postgres) | Reaproveita login, permissões, filiais, fila de vendedores, auditoria; o projeto cresce | **Escolhida** |
| B | Serviço intermediário separado WhatsApp↔Sankhya, painel só exibe | Dois sistemas, cadastros e permissões duplicados, transferência para vendedor cruza os dois | Descartada |
| C | Plataforma de chatbot pronta / n8n | Fraca em controle de acesso e BI próprio; ROADMAP já descartou N8N | Descartada |

Dados do Sankhya — **consulta ao vivo com cache curto** (escolhida) vs. sincronização periódica para tabelas locais. Ao vivo garante estoque/preço atual; o cache (estoque ~3 min, cadastro/preço ~15 min) protege o ERP. As tabelas `Produto`/`Estoque` existentes não são usadas para este fluxo.

Orçamento — **gravado no Sankhya como nota de orçamento** (decisão do usuário) vs. só PDF no painel. No Sankhya o vendedor converte com um clique e o BI cruza orçamento → pedido.

Validação de acesso — **lista de números autorizados + código de ativação gerado no cadastro** (decisão do usuário, 2026-12-12, substitui o "código pelo WhatsApp"). A Meta já garante que a mensagem vem do número, então um código enviado para o mesmo aparelho (por SMS ou WhatsApp) não acrescenta segurança. O código de ativação é mostrado uma vez ao vendedor, que o passa ao instalador por fora; protege contra número digitado errado e número reciclado pela operadora. Depois de ativado, vale até ser desativado (sem reconfirmação a cada 90 dias). Pode ser desligado por empresa; números importados por planilha entram já ativados.

## 5. Desenho

### 5.1 Visão geral

```
Instalador (WhatsApp)
      │
 360dialog ──webhook──► /api/webhooks/whatsapp/[token]
      ▲                         │
      │                 ┌───────▼────────┐
  fila de saída ◄───────│ Motor de fluxo │──► Acesso (autorizados, código)
  (retentativas)        └───────┬────────┘
                                │
                ┌───────────────┼───────────────────┐
                ▼               ▼                   ▼
        Cliente Sankhya    Orçamentos (local)   Transferência
        (consulta, nota)   + PDF                → fila/vendedor no painel
                │               │
                └──── Eventos (BI) ────► Tela de BI mensal
```

### 5.2 Canal WhatsApp (fase 2 do roadmap, recortada)

- `POST /api/webhooks/whatsapp/[token]`: identifica o `Canal` pelo `webhookToken`, valida a origem (cabeçalho/segredo do provedor), grava a mensagem de entrada (idempotente pelo `externoId`/wamid), atualiza status de entrega/leitura das mensagens de saída, responde 200 rápido e processa o fluxo em seguida.
- Envio por **fila de saída** (tabela + processador com retentativa e backoff). Tipos: texto, lista interativa, botões, documento (PDF), template (código de confirmação e reabertura fora da janela de 24h).
- Interface `ProvedorWhatsApp` com implementação 360dialog; credenciais do canal **criptografadas em repouso** (chave mestra no `.env`).
- Mensagens do bot e do instalador aparecem no histórico da conversa no painel (modelos `Conversa`/`Mensagem` existentes).

### 5.3 Controle de acesso

Novo cadastro **Número autorizado** (por empresa):
- telefone (E.164), nome, `codParc` do Sankhya (busca no Sankhya ao cadastrar), tipo (Instalador / Cliente), vendedor responsável (`codVend`, ligado a um usuário do painel), filial preferida, ativo, confirmado até (data), observação.
- Tela no painel com permissão própria (ex.: `acesso.autorizados`), auditoria de inclusão/alteração/bloqueio, importação por planilha CSV.

Regras:
- Número **não autorizado**: uma resposta fixa ("Canal exclusivo para parceiros cadastrados. Fale com seu vendedor."), no máximo uma vez a cada 24h por número; nenhuma informação do ERP; registra tentativa (aparece no BI).
- Número autorizado **ainda não ativado**: o bot pede o código de 6 dígitos que o vendedor passou (gerado no cadastro ou em "Novo código"; validade configurável, padrão 7 dias; 5 tentativas). Ativado → liberado até ser desativado. Código guardado só como HMAC. *(Implementado no Plano 1.)*
- Parceiro inativo/bloqueado no Sankhya ou desativado no painel → tratado como não autorizado.
- Limite diário por número (consultas e orçamentos, configurável) para conter uso indevido; ao atingir, oferece falar com o vendedor.

### 5.4 Integração Sankhya (`lib/sankhya/`)

- **Cliente**: login no Gateway, token em memória com renovação antes de expirar, timeout de 8 s, um nova tentativa em erro de rede, log de erros sem dados sensíveis. Credenciais por empresa, criptografadas.
- **Operações** (consultas fixas no código, parâmetros validados/escapados — o texto do instalador nunca é concatenado cru em SQL):
  - `buscarProdutos(termo)` — por código, referência ou parte do nome; só ativos e liberados para venda; até 10 resultados.
  - `consultarProduto(codProd, codParc)` — descrição, unidade, **preço do parceiro** (tabela de preço do parceiro, ou padrão), **estoque disponível por filial** (estoque − reservado, por empresa/local), **prazo**.
  - `incluirOrcamento(parceiro, itens, observação)` — inclui nota na TOP de orçamento com tipo de negociação, natureza, centro de resultado e vendedor configurados; retorna `NUNOTA` e totais calculados pelo Sankhya (o total do Sankhya é o que vale).
  - `situacaoOrcamentos(nunotas)` — verifica quais viraram pedido/faturamento (para o BI).
- **Mapeamento**: `Filial.codigo` = código da empresa/local de estoque no Sankhya (campo já existe). Filiais que entram na consulta são configuráveis.
- **Parâmetros por empresa** (tela de configuração): credenciais, TOP de orçamento, tipo de negociação, natureza, centro de resultado, tabela de preço padrão, validade do orçamento (dias), filiais exibidas.
- **Falha do Sankhya**: o bot responde "Sistema de consulta indisponível no momento" e oferece falar com o vendedor; nada de dado velho apresentado como atual, exceto o cache dentro da validade.
- **Prazo de pedido e chegada**: fonte a confirmar com o usuário (ver §8).

### 5.5 Fluxo de conversa (o que o instalador vê)

Menu principal em **lista interativa**:

```
Olá, João! O que vamos fazer?
[ Ver opções ▾ ]
  • Consultar produto
  • Novo orçamento
  • Meus orçamentos
  • Falar com vendedor
```

**Consultar produto**
```
Instalador: cabo 2,5
Bot: [lista] Encontrei 4 produtos:
      • 10234 – Cabo flexível 2,5mm 100m azul
      • 10235 – Cabo flexível 2,5mm 100m preto ...
Instalador: (escolhe 10234)
Bot: Cabo flexível 2,5mm 100m azul (10234)
     Preço: R$ 189,90 / RL
     Estoque:
       Matriz – 42
       Filial Centro – 8
       Filial Norte – 0 (chega em ~5 dias úteis)
     [Adicionar ao orçamento] [Nova consulta] [Menu]
```

**Novo orçamento** (carrinho)
- Buscar → escolher → quantidade → "[Adicionar outro] [Finalizar] [Cancelar]".
- Avisa quando a quantidade passa do estoque somado das filiais (não bloqueia; mostra o prazo).
- Ao finalizar: nome do cliente final (obrigatório) e telefone do cliente final (opcional, para o BI) → resumo com total → [Confirmar].
- Confirmar → cria no Sankhya → gera PDF → envia o documento: "Orçamento nº 12345 válido até 19/12. Encaminhe ao seu cliente."
- O carrinho fica salvo; se a conversa expirar, ao voltar o bot pergunta se quer continuar o orçamento em aberto.

**Meus orçamentos** — últimos 5: [Reenviar PDF] [Quero fechar pedido] (este último transfere ao vendedor com o nº do orçamento numa nota interna).

**Falar com vendedor** — transfere a conversa para o vendedor responsável do número; se ele não estiver disponível/fora do horário, para a fila do departamento de Vendas, com aviso de horário de atendimento.

Regras gerais: "menu" volta ao início a qualquer momento; 30 min sem resposta encerra a sessão do bot (carrinho preservado); mensagem fora do esperado → repete a pergunta com os botões; depois de 2 erros seguidos oferece o vendedor.

### 5.6 Editor de fluxo no painel (v1)

Substitui o `lib/fluxoEngine.ts` fixo por um motor que lê `Fluxo.definicao`. Os **tipos de nó** são fixos no código (mensagem, menu, consulta de produto, carrinho de orçamento, meus orçamentos, transferir, verificar acesso, horário de atendimento). No painel o administrador:
- edita todos os textos (saudação, menus, avisos, mensagens de erro, rodapé do PDF);
- liga/desliga, renomeia e reordena as opções do menu;
- configura timeout, limites diários, validade do orçamento, horário de atendimento, filiais exibidas.

Novas opções que exigem lógica nova (ex.: "segunda via de boleto") entram como novo tipo de nó no código.

### 5.7 Orçamentos (espelho local)

Modelos novos: `Orcamento` (empresa, número autorizado/contato, `codParc`, `nunota`, cliente final nome/telefone, status, total, validade, criado/convertido em, conversa de origem) e `OrcamentoItem` (`codProd`, descrição, quantidade, preço unitário, total). Status: `RASCUNHO`, `ENVIADO`, `ERRO`, `CONVERTIDO`, `EXPIRADO`, `CANCELADO`.

- Erro ao incluir no Sankhya → status `ERRO`, mensagem ao instalador oferecendo o vendedor, alerta no painel; nada de PDF sem `NUNOTA`.
- PDF gerado no servidor: logo e dados da empresa/filial, nº do orçamento (NUNOTA), data, validade, instalador, cliente final, itens, total, observação "preços e disponibilidade sujeitos a confirmação". Guardado para reenvio.
- Rotina diária consulta `situacaoOrcamentos` e marca `CONVERTIDO`; vencidos viram `EXPIRADO`.
- No painel: lista de orçamentos com filtros (instalador, período, status) e acesso ao PDF.

### 5.8 BI mensal

Tabela de **eventos** (empresa, número/parceiro, tipo, produto, filial, valor, data, dados extras): acesso negado, código enviado/confirmado, consulta, produto sem estoque, orçamento criado/erro/convertido/expirado, transferência ao vendedor.

Tela de BI (filtro de mês, filial, vendedor, instalador), exportação CSV:
- Por instalador: consultas, orçamentos, valor orçado, valor convertido, taxa de conversão, clientes finais distintos, transferências ao vendedor.
- Ranking de instaladores; destaque para **muitas consultas/orçamentos e conversão baixa** (sinal de uso indevido).
- Produtos mais consultados; produtos mais procurados **sem estoque** (por filial).
- Tentativas de acesso não autorizadas.
- Por vendedor: orçamentos da sua carteira e conversão.

### 5.9 Segurança e LGPD

- Nenhum dado do ERP antes de passar pelo controle de acesso — verificação em toda mensagem, não só na primeira.
- Credenciais (360dialog, Sankhya) criptografadas; nunca voltam ao front (padrão já usado em `lib/canais.ts`).
- Auditoria de cadastros de números, parâmetros e exportações do BI.
- Retenção de eventos e mensagens configurável; telefone do cliente final é opcional.

## 6. Ordem de entrega sugerida

1. Canal WhatsApp 360dialog: webhook, fila de saída, mensagens interativas e documento.
2. Cliente Sankhya + consulta de produto (preço, estoque por filial).
3. Números autorizados + código de confirmação + bloqueio de não autorizados (antes de qualquer uso real).
4. Orçamento no Sankhya + PDF + "Meus orçamentos".
5. Transferência ao vendedor responsável.
6. Eventos e tela de BI.
7. Motor de fluxo configurável + editor de textos/opções.

(1–3 juntos formam o primeiro piloto com poucos instaladores.)

## 7. Deixado para quem constrói

- Biblioteca de PDF e layout exato.
- Implementação da fila (tabela + processo no próprio Next ou worker separado) e do cache (memória vs. tabela).
- SQL exato no Sankhya, desde que respeite as regras de §5.4.
- Formato interno de `Fluxo.definicao`.

## 8. Chamadas do Claude (corrigir se necessário)

- **Vendedor "disponível"** = usuário do painel com sessão ativa nos últimos 15 min **e** dentro do horário de atendimento. Horário de atendimento por empresa (dias + faixa de horas + feriados), configurado nas opções do bot; por filial/vendedor fica para depois. Não entra status manual online/offline na v1.
- **Código de confirmação pelo WhatsApp** (template de autenticação), não SMS — ver §4.
- **Conversão orçamento → pedido** medida pelo vínculo nativo do Sankhya (faturamento do orçamento gerando o pedido). Conversão parcial conta o valor dos itens efetivamente faturados.

## 9. Preço (decisão do usuário, 2026-12-12)

**O preço é o de tabela definido pelo ERP.** O bot nunca calcula, aplica margem ou desconto: a consulta mostra o preço que o Sankhya atribui e o PDF mostra os valores que o Sankhya calculou na nota de orçamento. Consulta e PDF precisam bater; se a consulta não conseguir reproduzir a regra de preço do Sankhya, ela usa o mesmo serviço/regra de preço da nota.

*Chamada do Claude:* o parceiro da nota é o instalador (mantém o BI por instalador e a carteira do vendedor); o cliente final vai na observação da nota e no PDF. A tabela aplicada é a que o Sankhya usar para esse parceiro.

## 10. Em aberto (necessário antes das etapas 2 e 4 da §6; não muda a arquitetura)

1. Fonte do prazo de pedido e chegada.
2. Configuração do Sankhya: mapeamento filial ↔ empresa/local, empresa emissora do orçamento, regra de preço do parceiro (impostos incluídos?), forma de acesso à API, permissão para consultas SQL, ambiente de testes, uso do faturamento vinculado.
