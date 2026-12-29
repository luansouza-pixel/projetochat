import type { Contexto } from '../../../lib/auth';
import { auditar, empresaDa, ErroHttp, idDaRota, rota, texto } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';
import { lerAtalho, MSG_ATALHO } from '../../../lib/respostasRapidas';

async function carregar(ctx: Contexto, id: number) {
  const resposta = await prisma.respostaRapida.findFirst({ where: { id, empresaId: empresaDa(ctx) } });
  if (!resposta) throw new ErroHttp(404, 'Resposta não encontrada.');
  return resposta;
}

export default rota({
  PUT: {
    permissao: 'atendimento.transferir',
    executar: async (req, ctx) => {
      const { id } = await carregar(ctx, idDaRota(req));
      const atalho = lerAtalho(req.body?.atalho);
      if (!atalho) throw new ErroHttp(400, MSG_ATALHO);
      const conteudo = texto(req.body?.texto, { obrigatorio: true, max: 2000, nome: 'Texto' });
      const resposta = await prisma.respostaRapida.update({ where: { id }, data: { atalho, texto: conteudo }, select: { id: true, atalho: true, texto: true } });
      auditar(req, ctx, 'editar', 'resposta_rapida', id, { atalho });
      return resposta;
    },
  },
  DELETE: {
    permissao: 'atendimento.transferir',
    executar: async (req, ctx) => {
      const { id, atalho } = await carregar(ctx, idDaRota(req));
      await prisma.respostaRapida.delete({ where: { id } });
      auditar(req, ctx, 'excluir', 'resposta_rapida', id, { atalho });
      return { ok: true };
    },
  },
});
