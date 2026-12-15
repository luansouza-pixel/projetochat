import { auditar, empresaDa, rota, texto } from '../../../lib/api';
import { listaPermissoes } from '../../../lib/dados';
import { PERMISSOES, permissoesDoPerfil } from '../../../lib/permissoes';
import { prisma } from '../../../lib/prisma';
import { exigirSubconjunto } from '../../../lib/escalonamento';

export default rota({
  GET: {
    permissao: ['config.perfis', 'config.usuarios'],
    executar: async (_req, ctx) => {
      const perfis = await prisma.perfil.findMany({
        where: { empresaId: empresaDa(ctx) },
        orderBy: [{ padrao: 'desc' }, { nome: 'asc' }],
        include: { _count: { select: { usuarios: true } } },
      });
      return {
        perfis: perfis.map((p) => ({ ...p, permissoes: permissoesDoPerfil(p) })),
        catalogo: PERMISSOES,
      };
    },
  },
  POST: {
    permissao: 'config.perfis',
    executar: async (req, ctx, res) => {
      const permissoes = listaPermissoes(req.body?.permissoes ?? []);
      exigirSubconjunto(ctx, permissoes);
      const perfil = await prisma.perfil.create({
        data: {
          empresaId: empresaDa(ctx),
          nome: texto(req.body?.nome, { obrigatorio: true, max: 60, nome: 'Nome' }),
          descricao: texto(req.body?.descricao, { max: 200, nome: 'Descrição' }),
          permissoes,
        },
      });
      auditar(req, ctx, 'criar', 'perfil', perfil.id, { nome: perfil.nome, permissoes });
      res.status(201);
      return perfil;
    },
  },
});
