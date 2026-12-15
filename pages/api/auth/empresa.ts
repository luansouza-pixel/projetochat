import { ErroHttp, exigirSuperAdmin, inteiroOpcional, rota } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';

// Super admin: troca a empresa em uso nesta sessão.
export default rota({
  POST: {
    executar: async (req, ctx) => {
      exigirSuperAdmin(ctx);
      const empresaId = inteiroOpcional(req.body?.empresaId, 'Empresa');
      if (!empresaId) throw new ErroHttp(400, 'Informe a empresa.');
      await prisma.empresa.findUniqueOrThrow({ where: { id: empresaId } });
      await prisma.sessao.update({ where: { id: ctx.sessaoId }, data: { empresaId } });
      return { ok: true };
    },
  },
});
