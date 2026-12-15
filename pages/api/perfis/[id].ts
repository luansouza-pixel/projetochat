import { auditar, empresaDa, ErroHttp, idDaRota, rota, texto } from '../../../lib/api';
import { listaPermissoes } from '../../../lib/dados';
import { exigirSubconjunto } from '../../../lib/escalonamento';
import { prisma } from '../../../lib/prisma';

async function carregar(id: number, empresaId: number) {
  return prisma.perfil.findFirstOrThrow({ where: { id, empresaId }, include: { _count: { select: { usuarios: true } } } });
}

export default rota({
  PUT: {
    permissao: 'config.perfis',
    executar: async (req, ctx) => {
      const id = idDaRota(req);
      const atual = await carregar(id, empresaDa(ctx));
      if (atual.padrao && atual.nome === 'Administrador') {
        throw new ErroHttp(400, 'O perfil Administrador padrão não pode ser alterado.');
      }
      const permissoes = req.body?.permissoes === undefined ? undefined : listaPermissoes(req.body.permissoes);
      if (permissoes) exigirSubconjunto(ctx, permissoes);

      const perfil = await prisma.perfil.update({
        where: { id },
        data: {
          nome: atual.padrao ? undefined : texto(req.body?.nome, { max: 60, nome: 'Nome' }),
          descricao: texto(req.body?.descricao, { max: 200, nome: 'Descrição' }),
          permissoes,
        },
      });
      auditar(req, ctx, 'editar', 'perfil', id, { permissoes });
      return perfil;
    },
  },
  DELETE: {
    permissao: 'config.perfis',
    executar: async (req, ctx) => {
      const id = idDaRota(req);
      const atual = await carregar(id, empresaDa(ctx));
      if (atual.padrao) throw new ErroHttp(400, 'Perfis padrão não podem ser excluídos.');
      if (atual._count.usuarios > 0) throw new ErroHttp(400, 'Há usuários usando este perfil. Troque o perfil deles antes.');
      await prisma.perfil.delete({ where: { id } });
      auditar(req, ctx, 'excluir', 'perfil', id, { nome: atual.nome });
      return { ok: true };
    },
  },
});
