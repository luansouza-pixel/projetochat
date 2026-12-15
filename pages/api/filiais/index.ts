import { auditar, empresaDa, rota } from '../../../lib/api';
import { dadosFilial } from '../../../lib/dados';
import { prisma } from '../../../lib/prisma';

export default rota({
  GET: {
    permissao: 'config.empresa',
    executar: async (_req, ctx) =>
      prisma.filial.findMany({
        where: { empresaId: empresaDa(ctx) },
        orderBy: [{ matriz: 'desc' }, { nome: 'asc' }],
        include: { _count: { select: { canais: true, usuarios: true } } },
      }),
  },
  POST: {
    permissao: 'config.empresa',
    executar: async (req, ctx, res) => {
      const dados = dadosFilial(req.body, true);
      const filial = await prisma.filial.create({
        data: { ...dados, nome: dados.nome!, codigo: dados.codigo!, empresaId: empresaDa(ctx) },
      });
      auditar(req, ctx, 'criar', 'filial', filial.id, { nome: filial.nome });
      res.status(201);
      return filial;
    },
  },
});
