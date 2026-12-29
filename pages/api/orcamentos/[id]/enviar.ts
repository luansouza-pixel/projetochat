import { auditar, ErroHttp, idDaRota, inteiroOpcional, rota } from '../../../../lib/api';
import { whereOrcamentosVisiveis } from '../../../../lib/orcamento/api';
import { contatosParaEnvio, enviarAoContato } from '../../../../lib/orcamento/enviar';
import { prisma } from '../../../../lib/prisma';
import type { Contexto } from '../../../../lib/auth';

async function carregar(ctx: Contexto, id: number) {
  const o = await prisma.orcamento.findFirst({ where: { AND: [{ id }, whereOrcamentosVisiveis(ctx)] } });
  if (!o) throw new ErroHttp(404, 'Orçamento não encontrado.');
  return o;
}

export default rota({
  // GET ?busca= — a quem este orçamento pode ser enviado
  GET: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) => {
      if (!ctx.permissoes.has('atendimento.responder')) throw new ErroHttp(403, 'Você não tem permissão para enviar mensagens.');
      return contatosParaEnvio(ctx, await carregar(ctx, idDaRota(req)), String(req.query.busca ?? '').slice(0, 80));
    },
  },
  // POST { contatoId } — põe o PDF na fila da conversa mais recente do contato
  POST: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) => {
      if (!ctx.permissoes.has('atendimento.responder')) throw new ErroHttp(403, 'Você não tem permissão para enviar mensagens.');
      const o = await carregar(ctx, idDaRota(req));
      const contatoId = inteiroOpcional(req.body?.contatoId, 'Contato');
      if (!contatoId) throw new ErroHttp(400, 'Escolha o contato.');
      const conversaId = await enviarAoContato(ctx, o, contatoId);
      auditar(req, ctx, 'enviar', 'orcamento', String(o.id), { conversaId, contatoId });
      return { ok: true, conversaId };
    },
  },
});
