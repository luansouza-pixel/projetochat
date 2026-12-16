import { rota } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';
import { filtrosDaLista, orcamentoResumo, paginaDa, POR_PAGINA, whereOrcamentosVisiveis } from '../../../lib/orcamento/api';

// GET ?status=&instalador=&de=AAAA-MM-DD&ate=AAAA-MM-DD&pagina= — orçamentos feitos pelo WhatsApp, mais recentes primeiro.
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
});
