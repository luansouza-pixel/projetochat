import { auditar, empresaDa, idDaRota, rota, texto } from '../../../lib/api';
import { booleano } from '../../../lib/dados';
import { prisma } from '../../../lib/prisma';

export default rota({
  PUT: {
    permissao: 'config.departamentos',
    executar: async (req, ctx) => {
      const id = idDaRota(req);
      await prisma.departamento.findFirstOrThrow({ where: { id, empresaId: empresaDa(ctx) } });
      const dados = { nome: texto(req.body?.nome, { max: 80, nome: 'Nome' }), ativo: booleano(req.body?.ativo) };
      const departamento = await prisma.departamento.update({ where: { id }, data: dados });
      auditar(req, ctx, 'editar', 'departamento', id, dados);
      return departamento;
    },
  },
});
