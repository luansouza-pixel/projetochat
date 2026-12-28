# Plano 7 — Assistente de IA nas conversas do WhatsApp

Aprovado em conversa em 2026-12-28 (opção A e as regras abaixo).

## Intenção

O instalador escreve do jeito dele ("bom dia, tem cabo pp 2x1,5 aí?") e o bot responde sozinho com produto, preço do estado dele e estoque, sem obrigar a passar por menus. A equipe só entra quando é preciso.

**Não pode acontecer:** preço ou estoque inventado; dado do ERP para número não autorizado ou parceiro bloqueado; bot falando por cima de um atendente; cliente preso no bot.

**Fora deste plano:** a IA comparar ou recomendar produtos; entender áudio ou foto; ligar vários números de uma vez ou pela importação CSV; gravar a nota no Sankhya (depende da TOP de teste e de permissões); mudar o assistente interno do painel.

## Abordagens consideradas

- **A. Passo novo no Fluxo do bot (escolhida):** aproveita boas-vindas, horário, orçamento, transferência, validação e simulador. Exige colocar o passo no fluxo.
- **B. Assistente no lugar do fluxo:** resposta livre desde a primeira mensagem, mas menu, horário e orçamento teriam de ser refeitos.
- **C. Só quando o menu não entende:** muda pouco, e o cliente quase não percebe.

## Comportamento

### Passo "Assistente de IA"
Campos: texto de abertura; tabela de preço (a principal, e o estado vem da filial); passo de orçamento (opcional); "Menu vai para"; "Com o assistente desligado vai para".

- Número com o assistente **desligado** (padrão) nem vê o passo: segue pelo caminho "desligado". Desligar no meio da conversa vale já na próxima mensagem.
- Número **ligado**: recebe o texto de abertura e escreve livremente.

### O que a IA faz
A IA recebe só as últimas 5 mensagens que o cliente digitou neste passo e devolve uma intenção, mais o texto a buscar. **Ela não escreve nada que o cliente leia.**

| Intenção | O que o bot faz |
|---|---|
| `buscar` | Consulta o ERP. Um produto: detalhe com opções. Vários: lista numerada. Nenhum: avisa e pede outro nome |
| `saudacao` | Pede o código ou o nome do produto |
| `orcamento` | Vai ao passo de orçamento; sem ele no passo, chama um atendente |
| `atendente` | Passa para a fila do departamento padrão |
| `nao_entendi` | Pede para escrever de outro jeito; na segunda vez seguida, chama um atendente |

- "2", "o 2" e "item 2" escolhem na lista sem usar a IA. "atendente" e "menu" também não usam a IA.
- "e o de 4mm?" funciona porque as mensagens anteriores do cliente vão junto.

### Falhas e limites
- **IA fora do ar, sem chave ou sem cota:** o texto, sem saudações e palavras de pedido nas pontas, vira busca direta. A IA tem 8 segundos para responder.
- **ERP fora do ar:** aviso e atendente, como na consulta atual.
- **Áudio, foto ou localização sem texto:** o bot pede para escrever; conta como "não entendi".
- **10 mensagens por minuto por número:** a primeira acima do limite recebe um aviso; as seguintes ficam sem resposta até o minuto passar. Escolhas por número não contam.
- **Atendente assumiu enquanto a IA pensava:** a resposta do bot é descartada.

### Segurança e privacidade
- Número autorizado e ativado, e parceiro ativo no Sankhya, são conferidos **antes** de chamar a IA ou o ERP.
- Vai ao Google só o que o cliente digitou. Não vão: nome do cadastro, telefone, preço, estoque nem respostas do bot.
- A resposta da IA só pode ser uma intenção da lista e um texto de busca de até 100 caracteres. Uma mensagem maliciosa do cliente não tira dela nenhum dado.
- A chave do Gemini nunca vai ao navegador, a erros ou a registros.
- Recomendação ao usuário: plano pago do Gemini antes de abrir para todos os clientes.

### Telas
- **Números autorizados:** marcador "Assistente de IA" no cadastro e indicação na lista.
- **Fluxo do bot:** passo novo no editor, com validação ao publicar.
- **Simulador:** marcador "Assistente ligado" (começa ligado) e uma linha mostrando o que a IA entendeu. Usa a IA e o ERP de verdade, sem gravar nada.

## Decisões minhas
- "Não encontrei o produto" não conta como "não entendi".
- O fluxo existente do usuário não é alterado: o passo é colocado por ele ou a pedido dele.
- As mensagens do cliente usadas como contexto ficam no estado da conversa (`fluxoEstado`) e somem quando ele sai do passo.
