import { auditar, exigirSuperAdmin, idDaRota, rota, texto } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';

export default rota({
  // Super admin: editar dados, plano e ativar/desativar a empresa
  PUT: {
    permissao: 'config.empresa',
    executar: async (req, ctx) => {
      exigirSuperAdmin(ctx);
      const id = idDaRota(req);
      const dados = {
        nome: texto(req.body?.nome, { max: 150, nome: 'Nome' }),
        plano: texto(req.body?.plano, { max: 60, nome: 'Plano' }),
        ativa: typeof req.body?.ativa === 'boolean' ? req.body.ativa : undefined,
      };
      const empresa = await prisma.empresa.update({ where: { id }, data: dados });
      if (dados.ativa === false) {
        // derruba as sessões dos usuários da empresa desativada
        await prisma.sessao.deleteMany({ where: { usuario: { empresaId: id, superAdmin: false } } });
      }
      auditar(req, ctx, 'editar', 'empresa', id, dados);
      return empresa;
    },
  },
});
