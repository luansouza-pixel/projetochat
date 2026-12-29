import { empresaDa, rota } from '../../../lib/api';
import { carregarConversa, numeroDaConversa } from '../../../lib/conversas';
import { lerConfig } from '../../../lib/erp/mapear';
import { whereNumerosVisiveis } from '../../../lib/orcamento/api';
import { prisma } from '../../../lib/prisma';

// GET ?conversaId= — o que a tela "Novo orçamento" precisa: instaladores, tabelas e o instalador da conversa aberta.
export default rota({
  GET: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) => {
      const conversaId = Number(req.query.conversaId) || null;
      const [numeros, integracao, daConversa] = await Promise.all([
        prisma.numeroAutorizado.findMany({
          where: whereNumerosVisiveis(ctx),
          orderBy: { nome: 'asc' },
          select: { id: true, nome: true, telefone: true, endereco: true, logoArquivoId: true, filial: { select: { nome: true, uf: true } } },
        }),
        prisma.integracaoErp.findUnique({ where: { empresaId: empresaDa(ctx) }, select: { config: true } }),
        conversaId ? carregarConversa(ctx, conversaId).then(numeroDaConversa) : null,
      ]);
      return {
        numeroId: daConversa?.numero?.id ?? null,
        tabelas: lerConfig(integracao?.config).tabelas,
        instaladores: numeros.map(({ filial, endereco, logoArquivoId, ...n }) => ({ ...n, filial: filial?.nome ?? null, uf: filial?.uf ?? null, temEndereco: Boolean(endereco), temLogo: logoArquivoId !== null })),
      };
    },
  },
});
