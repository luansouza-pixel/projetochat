import { auditar, empresaDa, ErroHttp, inteiroOpcional, rota } from '../../lib/api';
import { garantirDaEmpresa } from '../../lib/dados';
import { prisma } from '../../lib/prisma';
import { configDaEmpresa } from '../../lib/autorizadosApi';

// Configuração do acesso pelo WhatsApp (por empresa)
export default rota({
  GET: {
    permissao: 'acesso.autorizados',
    executar: async (_req, ctx) => {
      const { exigirCodigoAtivacao, diasValidadeCodigo, departamentoPadraoId } = await configDaEmpresa(empresaDa(ctx));
      return { exigirCodigoAtivacao, diasValidadeCodigo, departamentoPadraoId };
    },
  },

  // { exigirCodigoAtivacao, diasValidadeCodigo (1–90), departamentoPadraoId }
  PUT: {
    permissao: 'acesso.autorizados',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const b = req.body ?? {};
      const exigirCodigoAtivacao = typeof b.exigirCodigoAtivacao === 'boolean' ? b.exigirCodigoAtivacao : undefined;
      const diasValidadeCodigo = b.diasValidadeCodigo === undefined ? undefined : Number(b.diasValidadeCodigo);
      if (diasValidadeCodigo !== undefined && (!Number.isInteger(diasValidadeCodigo) || diasValidadeCodigo < 1 || diasValidadeCodigo > 90)) {
        throw new ErroHttp(400, 'A validade do código deve ser de 1 a 90 dias.');
      }
      const departamentoPadraoId = inteiroOpcional(b.departamentoPadraoId, 'Departamento');
      await garantirDaEmpresa('departamento', empresaId, [departamentoPadraoId]);

      const dados = { exigirCodigoAtivacao, diasValidadeCodigo, departamentoPadraoId };
      const config = await prisma.configBot.upsert({
        where: { empresaId },
        create: { empresaId, ...dados, departamentoPadraoId: departamentoPadraoId ?? null },
        update: dados,
        select: { exigirCodigoAtivacao: true, diasValidadeCodigo: true, departamentoPadraoId: true },
      });
      auditar(req, ctx, 'editar', 'configBot', empresaId, config);
      return config;
    },
  },
});
