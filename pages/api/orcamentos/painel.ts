import { ErroHttp, rota } from '../../../lib/api';
import { ErroOrcamento } from '../../../lib/orcamento/carrinho';
import { adicionarPeloPainel, cancelarPeloPainel, carrinhoDoPainel, gravarPeloPainel, instaladoresParaOrcamento, removerPeloPainel } from '../../../lib/orcamento/painel';

// Orçamento montado pela tela de Estoque.
// GET ?numero= — instaladores com parceiro e o carrinho aberto do escolhido.
// POST { numero, acao: 'adicionar' (item) | 'remover' (codProd) | 'cancelar' | 'gravar' (cliente) }.

const inteiro = (v: unknown) => (typeof v === 'number' ? v : Number(v));

/** Mensagem do orçamento (regra de negócio) vira 400 */
async function comErroDeOrcamento<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErroOrcamento) throw new ErroHttp(400, e.message);
    throw e;
  }
}

const carrinhoPublico = (c: Awaited<ReturnType<typeof carrinhoDoPainel>>) =>
  c && { id: c.id, itens: c.itens.map((i) => ({ codProd: i.codProd, descricao: i.descricao, unidade: i.unidade, quantidade: i.quantidade.toNumber() })) };

export default rota({
  GET: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) =>
      comErroDeOrcamento(async () => {
        const instaladores = await instaladoresParaOrcamento(ctx);
        const numero = req.query.numero ? inteiro(req.query.numero) : null;
        return { instaladores, carrinho: numero ? carrinhoPublico(await carrinhoDoPainel(ctx, numero)) : null };
      }),
  },
  POST: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) =>
      comErroDeOrcamento(async () => {
        const b = (req.body ?? {}) as Record<string, unknown>;
        const numero = inteiro(b.numero);
        if (!Number.isInteger(numero)) throw new ErroHttp(400, 'Escolha o instalador.');
        switch (b.acao) {
          case 'adicionar': {
            const item = (b.item ?? {}) as Record<string, unknown>;
            await adicionarPeloPainel(ctx, numero, {
              codProd: inteiro(item.codProd),
              descricao: String(item.descricao ?? ''),
              unidade: typeof item.unidade === 'string' ? item.unidade : null,
              quantidade: inteiro(item.quantidade),
            });
            break;
          }
          case 'remover':
            await removerPeloPainel(ctx, numero, inteiro(b.codProd));
            break;
          case 'cancelar':
            await cancelarPeloPainel(ctx, numero);
            break;
          case 'gravar': {
            const cliente = (b.cliente ?? {}) as Record<string, unknown>;
            return gravarPeloPainel(ctx, numero, { nome: typeof cliente.nome === 'string' ? cliente.nome : undefined, telefone: typeof cliente.telefone === 'string' ? cliente.telefone : undefined }, new Date());
          }
          default:
            throw new ErroHttp(400, 'Ação inválida.');
        }
        return { carrinho: carrinhoPublico(await carrinhoDoPainel(ctx, numero)) };
      }),
  },
});
