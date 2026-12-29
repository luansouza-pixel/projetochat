import { auditar, rota } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';
import { criarOrcamento, PrecoMudou, type CorpoOrcamento } from '../../../lib/orcamento/salvar';
import { filtrosDaLista, orcamentoResumo, paginaDa, POR_PAGINA, whereOrcamentosVisiveis } from '../../../lib/orcamento/api';

// GET ?situacao=&status=&instalador=&cliente=&de=AAAA-MM-DD&ate=AAAA-MM-DD&pagina= — mais recentes primeiro.
// POST { numeroId, tabela, itens: [{ codigo, quantidade, precoVisto }], clienteNome?, clienteTelefone?, conversaId? } — salva no painel, com PDF.
// 409 { erro, precos } quando algum preço mudou no ERP desde que a tela mostrou.
export default rota({
  GET: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) => {
      const where = { AND: [whereOrcamentosVisiveis(ctx), filtrosDaLista(req.query)] };
      const pagina = paginaDa(req.query);
      const [itens, total] = await Promise.all([
        prisma.orcamento.findMany({
          where,
          orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }],
          skip: (pagina - 1) * POR_PAGINA,
          take: POR_PAGINA,
          include: { numeroAutorizado: { select: { nome: true } } },
        }),
        prisma.orcamento.count({ where }),
      ]);
      return { itens: itens.map(orcamentoResumo), total, pagina, porPagina: POR_PAGINA };
    },
  },
  POST: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx, res) => {
      try {
        const criado = await criarOrcamento(ctx, (req.body ?? {}) as CorpoOrcamento, new Date());
        auditar(req, ctx, 'criar', 'orcamento', String(criado.id), { total: criado.total });
        res.status(201);
        return criado;
      } catch (e) {
        if (!(e instanceof PrecoMudou)) throw e;
        res.status(409).json({ erro: e.message, precos: e.precos });
      }
    },
  },
});
