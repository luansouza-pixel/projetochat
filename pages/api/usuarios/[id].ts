import { auditar, empresaDa, ErroHttp, idDaRota, rota } from '../../../lib/api';
import { exigirSubconjunto } from '../../../lib/escalonamento';
import { permissoesDoPerfil } from '../../../lib/permissoes';
import { prisma } from '../../../lib/prisma';
import { gerarHashSenha } from '../../../lib/senha';
import { camposUsuario, lerUsuario, usuarioPublico } from '../../../lib/usuarios';

export default rota({
  PUT: {
    permissao: 'config.usuarios',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const id = idDaRota(req);
      const atual = await prisma.usuario.findFirstOrThrow({
        where: { id, empresaId, superAdmin: false },
        include: { perfil: true },
      });
      // Não pode editar quem tem mais poder que você
      exigirSubconjunto(ctx, permissoesDoPerfil(atual.perfil));

      const dados = await lerUsuario(req, ctx, empresaId, false);
      if (id === ctx.usuario.id && (dados.ativo === false || (dados.perfilId && dados.perfilId !== atual.perfilId))) {
        throw new ErroHttp(400, 'Você não pode desativar nem trocar o próprio perfil.');
      }

      const usuario = await prisma.$transaction(async (tx) => {
        if (dados.filiais) {
          await tx.usuarioFilial.deleteMany({ where: { usuarioId: id } });
          await tx.usuarioFilial.createMany({ data: dados.filiais.map((filialId) => ({ usuarioId: id, filialId })) });
        }
        if (dados.departamentos) {
          await tx.usuarioDepartamento.deleteMany({ where: { usuarioId: id } });
          await tx.usuarioDepartamento.createMany({
            data: dados.departamentos.map((departamentoId) => ({ usuarioId: id, departamentoId })),
          });
        }
        // Desativado ou senha trocada: derruba as sessões abertas
        if (dados.ativo === false || dados.senha) await tx.sessao.deleteMany({ where: { usuarioId: id } });

        return tx.usuario.update({
          where: { id },
          data: {
            nome: dados.nome,
            email: dados.email,
            perfilId: dados.perfilId ?? undefined,
            todasFiliais: dados.todasFiliais,
            codVendSankhya: dados.codVendSankhya,
            ativo: dados.ativo,
            senhaHash: dados.senha ? await gerarHashSenha(dados.senha) : undefined,
          },
          select: camposUsuario,
        });
      });

      auditar(req, ctx, 'editar', 'usuario', id, {
        perfilId: dados.perfilId ?? null,
        ativo: dados.ativo ?? null,
        senhaAlterada: Boolean(dados.senha),
      });
      return usuarioPublico(usuario);
    },
  },
});
