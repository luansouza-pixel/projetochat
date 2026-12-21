import type { Prisma } from '@prisma/client';
import { auditar, empresaDa, ErroHttp, rota } from '../../../../lib/api';
import { booleano } from '../../../../lib/dados';
import { integracaoPublica, limparCacheErp, mesclarCredenciaisErp, SO_ADMIN } from '../../../../lib/erp/consultar';
import { lerConfig, lerTipo } from '../../../../lib/erp/mapear';
import { esquecerSessoesSankhya } from '../../../../lib/erp/sankhya';
import { prisma } from '../../../../lib/prisma';

export default rota({
  GET: {
    permissao: 'integracoes.gerenciar',
    executar: async (_req, ctx) => integracaoPublica(empresaDa(ctx), ctx.usuario.superAdmin),
  },

  // { tipo, ativo, config, credenciais } — credenciais vazias mantêm as gravadas; "-" apaga
  PUT: {
    permissao: 'integracoes.gerenciar',
    executar: async (req, ctx) => {
      if (!ctx.usuario.superAdmin) throw new ErroHttp(403, SO_ADMIN);
      const empresaId = empresaDa(ctx);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const tipo = lerTipo(b.tipo);
      const ativo = booleano(b.ativo) ?? false;
      const config = lerConfig(b.config) as unknown as Prisma.InputJsonObject;

      const atual = await prisma.integracaoErp.findUnique({ where: { empresaId }, select: { credenciais: true } });
      const credenciais = mesclarCredenciaisErp(atual?.credenciais, b.credenciais);
      await prisma.integracaoErp.upsert({
        where: { empresaId },
        create: { empresaId, tipo, ativo, config, credenciais },
        update: { tipo, ativo, config, credenciais },
      });
      // Nada de resposta velha nem sessão com a credencial antiga depois de salvar
      limparCacheErp(empresaId);
      esquecerSessoesSankhya(empresaId);
      auditar(req, ctx, 'editar', 'integracaoErp', String(empresaId), { tipo, ativo });
      return integracaoPublica(empresaId, true);
    },
  },
});
