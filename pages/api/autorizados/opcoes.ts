import { empresaDa, rota } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';

// Listas para os campos de seleção da tela de números autorizados
export default rota({
  GET: {
    permissao: 'acesso.autorizados',
    executar: async (_req, ctx) => {
      const empresaId = empresaDa(ctx);
      const [vendedores, filiais, departamentos] = await Promise.all([
        prisma.usuario.findMany({ where: { empresaId, ativo: true }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } }),
        prisma.filial.findMany({ where: { empresaId, ativa: true }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } }),
        prisma.departamento.findMany({ where: { empresaId, ativo: true }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } }),
      ]);
      return { vendedores, filiais, departamentos };
    },
  },
});
