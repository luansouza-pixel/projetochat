import { rota } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';

// Dados da sessão atual: usuário, empresa em uso, permissões e filiais acessíveis.
export default rota({
  GET: {
    executar: async (_req, ctx) => {
      const empresa = ctx.empresaId
        ? await prisma.empresa.findUnique({ where: { id: ctx.empresaId }, select: { id: true, nome: true, plano: true } })
        : null;

      const filiais = ctx.empresaId
        ? await prisma.filial.findMany({
            where: { empresaId: ctx.empresaId, ativa: true, ...(ctx.filiais ? { id: { in: ctx.filiais } } : {}) },
            select: { id: true, nome: true, codigo: true, matriz: true },
            orderBy: [{ matriz: 'desc' }, { nome: 'asc' }],
          })
        : [];

      const empresas = ctx.usuario.superAdmin
        ? await prisma.empresa.findMany({ select: { id: true, nome: true }, orderBy: { nome: 'asc' } })
        : undefined;

      return {
        usuario: ctx.usuario,
        perfil: ctx.perfil,
        permissoes: [...ctx.permissoes],
        empresa,
        filiais,
        empresas,
      };
    },
  },
});
