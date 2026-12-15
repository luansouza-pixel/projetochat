import { empresaDa, rota } from '../../../../lib/api';
import { decifrarCredenciais, executarConsulta, mesclarCredenciaisErp } from '../../../../lib/erp/consultar';
import { lerConfig, lerTipo } from '../../../../lib/erp/mapear';
import { prisma } from '../../../../lib/prisma';

// POST { busca, tipo, config, credenciais } — testa a configuração que está NA TELA (sem salvar),
// usando as credenciais gravadas quando o campo foi deixado em branco. Não usa cache.
export default rota({
  POST: {
    permissao: 'integracoes.gerenciar',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const tipo = lerTipo(b.tipo);
      const config = lerConfig(b.config);
      const atual = await prisma.integracaoErp.findUnique({ where: { empresaId }, select: { credenciais: true } });
      const cred = decifrarCredenciais(mesclarCredenciaisErp(atual?.credenciais, b.credenciais));

      const inicio = Date.now();
      const resultado = await executarConsulta(empresaId, tipo, config, cred, String(b.busca ?? ''));
      if (atual) await prisma.integracaoErp.update({ where: { empresaId }, data: { ultimoTesteEm: new Date() } });
      return { ...resultado, ms: Date.now() - inicio, tabelas: config.tabelas };
    },
  },
});
