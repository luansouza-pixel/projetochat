# Orçamentos no painel — desenho aprovado (2026-12-29)

**Por quê:** a tela Estoque não tinha rolagem nem era intuitiva, e o orçamento do painel dependia da gravação no Sankhya, que não está liberada. O atendente precisa montar o orçamento rápido, inclusive durante a conversa, e entregar um PDF com a marca do instalador.

**Aprovado pelo usuário** ("Pode seguir"):
1. Estoque sai do menu; a consulta Ctrl + K continua.
2. **Novo orçamento** (tela Orçamentos): busca à esquerda (foto, saldo por filial, preço), itens à direita, cada lado com a própria rolagem. Escolhe instalador e tabela (PSD, PSCF 30%, PSCF 50%); a UF da filial dele define a versão (MT/PA).
3. Lista com Pendentes, Atendidos, Cancelados e Todos, além de instalador, cliente e período. Nasce pendente; "atendido" é manual (integração com o ERP fica para depois). "Enviar por mensagem" a um contato cadastrado que já tenha conversa.
4. Na conversa, **Criar orçamento** abre a mesma tela com o cliente preenchido; ao salvar, envia ali mesmo.
5. PDF: logo e endereço **do instalador** no topo, itens com foto, unitário, total e validade. Logo e endereço no cadastro de Números autorizados.
6. Fotos do Sankhya nas listas e junto do produto enviado ao cliente; sem foto, ícone neutro.

**Regras:** preço congelado ao salvar, sempre relido do ERP no servidor (o navegador só informa o preço que viu; se mudou, avisa e não salva). Atendente (perfil Operador) ganha `orcamentos.ver`. O orçamento pelo bot continua como está. Nada é gravado no Sankhya por esta tela.

**Abordagens:** (a) reaproveitar o carrinho que grava no Sankhya: descartada, a gravação não está liberada; (b) **escolhida:** orçamento salvo de uma vez no FutureChat com status `SALVO`, que a confirmação no Sankhya não pega sozinha, e situação própria (`PENDENTE`, `ATENDIDO`, `CANCELADO`).

## Plano (execução nativa, teste antes)

1. Banco: `StatusOrcamento.SALVO`, `SituacaoOrcamento`, `Orcamento.{situacao, atendidoEm, tabelaNome, criadoPorId}`, `NumeroAutorizado.{endereco, logoArquivoId}`; logo JPG/PNG até 2 MB, visível a `acesso.autorizados`/`orcamentos.ver` e fora da limpeza.
2. `lib/erp/imagem.ts` `imagemDoProduto(empresaId, codigo)` + `GET /api/erp/imagem?codigo=` (204 sem foto); `produtosPorCodigo(empresaId, codigos)`.
3. `lib/orcamento/salvar.ts` `criarOrcamento`; rotas `POST /api/orcamentos`, `GET /api/orcamentos/opcoes`, `PATCH /api/orcamentos/[id]`, `GET/POST /api/orcamentos/[id]/enviar` (no lugar de `reenviar`).
4. PDF novo (`lib/orcamento/pdf.ts`, `gerarPdf.ts`).
5. Telas: `components/orcamento/NovoOrcamento.tsx`, `TelaOrcamentos`, `FotoProduto`; remove `TelaEstoque`, `PainelOrcamento`, `lib/orcamento/painel.ts` e a rota `painel`; rolagem no `<main>`.
6. Conversa: botão Criar orçamento, foto junto do produto.

**Atenção na revisão:** instalador sem filial ou UF sem tabela; preço que muda entre a busca e o salvar; ERP sem responder a foto; outra empresa ou filial; orçamento cancelado não pode ser enviado.
