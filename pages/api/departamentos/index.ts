import { auditar, empresaDa, rota, texto } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';

export default rota({
  // Também liberado para quem atende (lista de transferência) e para quem edita o fluxo do bot (destino das transferências)
  GET: {
    permissao: ['config.departamentos', 'atendimento.ver', 'config.fluxos'],
    executar: async (_req, ctx) =>
      prisma.departamento.findMany({
        where: { empresaId: empresaDa(ctx) },
        orderBy: { nome: 'asc' },
        include: { _count: { select: { usuarios: true } } },
      }),
  },
  POST: {
    permissao: 'config.departamentos',
    executar: async (req, ctx, res) => {
      const departamento = await prisma.departamento.create({
        data: { empresaId: empresaDa(ctx), nome: texto(req.body?.nome, { obrigatorio: true, max: 80, nome: 'Nome' }) },
      });
      auditar(req, ctx, 'criar', 'departamento', departamento.id, { nome: departamento.nome });
      res.status(201);
      return departamento;
    },
  },
});
