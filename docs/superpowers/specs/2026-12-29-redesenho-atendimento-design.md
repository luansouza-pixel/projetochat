# Redesenho do painel e do atendimento

Aprovado pelo usuário em 29/12/2026, com a prévia da tela Mensagens.

**Intenção:** painel com cara de SaaS corporativo (referência: Octadesk), que junte atendimento por WhatsApp, bot e ERP, com hierarquia visual clara e atendimento rápido.

## Visual
- Uma fonte de verdade: `lib/tema.ts` (cores claras e escuras). `UiProvider` publica as mesmas cores como variáveis CSS para `styles/globals.css`.
- Fundo `#F8FAFC`, cartões e colunas `#FFFFFF` com borda `#E2E8F0` e sombra leve, primária `#1D4ED8`. Texto sobre fundo com contraste mínimo de 4,5:1.
- Fonte Inter servida pelo painel. Pesos: 700 títulos, 600 nomes e rótulos, 500 metadados fortes, 400 texto. Números do ERP com algarismos de mesma largura.
- Modo escuro continua.

## Atendimento
- **Ativos** inclui as conversas com o bot. Quem não tem "ver todas" vê só as próprias.
- Contador da aba muda de cor com pendência: Ativos = conversas de atendente com mensagem não lida; Fila = qualquer conversa; Interno = não lidas.
- Selos saem da situação real: Bot ativo, Na fila, Humano (com o nome) e Aguardando orçamento (orçamento em montagem, gravando ou com erro).
- **Pausar bot** = assumir a conversa. **Retomar bot** devolve a conversa ao fluxo, que recomeça do início na próxima mensagem do cliente. Só com fluxo ligado e publicado no canal.
- **Ctrl + K** abre a consulta ao ERP em qualquer tela.
- **Produto:** o texto (nome, preço da tabela do estado da filial do cliente, saldo) vai para o campo de digitação, para revisão. Parceiro inativo no Sankhya: recusa.
- **Orçamento PDF:** só orçamentos já gravados do número daquela conversa; sai na conversa aberta. Nada é gravado no Sankhya.
- **Respostas rápidas:** `/` abre a lista. Cadastro em Configurações → WhatsApp e chats, para quem tem "Transferir / finalizar conversas de outros". Usa a tabela `RespostaRapida`, que já existia.

## Fora do escopo
Criar orçamento novo pelo chat, etiquetas manuais, tempo real por SSE, mudança na estrutura do banco.

## Alternativas
1. Tokens em `lib/tema.ts` mantendo os estilos por componente (**escolhida**): alcança todas as telas com pouco risco.
2. Reescrever em Tailwind: mais padronizado, mas refaz 30 telas de uma vez.
3. Biblioteca de componentes pronta: visual menos próprio e dependência grande.
