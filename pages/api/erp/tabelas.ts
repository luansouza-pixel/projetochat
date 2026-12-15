import { empresaDa, rota } from '../../../lib/api';
import { lerConfig } from '../../../lib/erp/mapear';
import { prisma } from '../../../lib/prisma';

// GET — tabelas de preço da integração com o ERP (para o editor do fluxo escolher qual mostrar). Sem segredos.
export default rota({
  GET: {
    permissao: ['config.fluxos', 'produtos.ver', 'integracoes.gerenciar'],
    executar: async (_req, ctx) => {
      const integracao = await prisma.integracaoErp.findUnique({ where: { empresaId: empresaDa(ctx) }, select: { ativo: true, config: true } });
      return { ativo: integracao?.ativo ?? false, configurada: Boolean(integracao), tabelas: lerConfig(integracao?.config).tabelas };
    },
  },
});
