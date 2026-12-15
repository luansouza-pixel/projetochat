import { auditar, ErroHttp, rota } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';
import { conferirSenha, gerarHashSenha, validarForcaSenha } from '../../../lib/senha';

// Troca da própria senha. Encerra as outras sessões do usuário.
export default rota({
  POST: {
    executar: async (req, ctx) => {
      const senhaAtual = String(req.body?.senhaAtual || '');
      const novaSenha = String(req.body?.novaSenha || '');
      const problema = validarForcaSenha(novaSenha);
      if (problema) throw new ErroHttp(400, problema);

      const usuario = await prisma.usuario.findUniqueOrThrow({ where: { id: ctx.usuario.id } });
      if (!(await conferirSenha(senhaAtual, usuario.senhaHash))) throw new ErroHttp(400, 'Senha atual incorreta.');

      await prisma.$transaction([
        prisma.usuario.update({ where: { id: usuario.id }, data: { senhaHash: await gerarHashSenha(novaSenha) } }),
        prisma.sessao.deleteMany({ where: { usuarioId: usuario.id, id: { not: ctx.sessaoId } } }),
      ]);
      auditar(req, ctx, 'trocar_senha', 'usuario', usuario.id);
      return { ok: true };
    },
  },
});
