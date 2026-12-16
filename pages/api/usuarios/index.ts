import { auditar, empresaDa, pode, rota } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';
import { gerarHashSenha } from '../../../lib/senha';
import { camposUsuario, lerUsuario, usuarioPublico } from '../../../lib/usuarios';

export default rota({
  // Com config.usuarios: lista completa. Só com interno.usar: nomes para o chat interno.
  GET: {
    permissao: ['config.usuarios', 'interno.usar', 'supervisao.ver'],
    executar: async (_req, ctx) => {
      const empresaId = empresaDa(ctx);
      const where = { empresaId, superAdmin: false };
      if (!pode(ctx, 'config.usuarios')) {
        return prisma.usuario.findMany({
          where: { ...where, ativo: true },
          select: { id: true, nome: true, ativo: true },
          orderBy: { nome: 'asc' },
        });
      }
      const usuarios = await prisma.usuario.findMany({ where, select: camposUsuario, orderBy: { nome: 'asc' } });
      return usuarios.map(usuarioPublico);
    },
  },
  POST: {
    permissao: 'config.usuarios',
    executar: async (req, ctx, res) => {
      const empresaId = empresaDa(ctx);
      const dados = await lerUsuario(req, ctx, empresaId, true);
      const usuario = await prisma.usuario.create({
        data: {
          empresaId,
          nome: dados.nome!,
          email: dados.email!,
          senhaHash: await gerarHashSenha(dados.senha!),
          perfilId: dados.perfilId!,
          todasFiliais: dados.todasFiliais ?? true,
          codVendSankhya: dados.codVendSankhya ?? null,
          filiais: { create: (dados.filiais || []).map((filialId) => ({ filialId })) },
          departamentos: { create: (dados.departamentos || []).map((departamentoId) => ({ departamentoId })) },
        },
        select: camposUsuario,
      });
      auditar(req, ctx, 'criar', 'usuario', usuario.id, { email: usuario.email, perfilId: dados.perfilId });
      res.status(201);
      return usuarioPublico(usuario);
    },
  },
});
