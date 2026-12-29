import type { Prisma } from '@prisma/client';
import type { Contexto } from '../../../../lib/auth';
import { auditar, ErroHttp, exigir, idDaRota, inteiroOpcional, rota } from '../../../../lib/api';
import { carregarConversa, exigirDonoOuGestor, numeroDaConversa } from '../../../../lib/conversas';
import { orcamentoResumo, whereOrcamentosVisiveis } from '../../../../lib/orcamento/api';
import { prisma } from '../../../../lib/prisma';
import { enfileirar, motivoParaNaoEnviar } from '../../../../lib/whatsapp/fila';

/** Gravados no Sankhya, com PDF, do número autorizado desta conversa (de qualquer conversa dele) */
const doCliente = (ctx: Contexto, numeroAutorizadoId: number): Prisma.OrcamentoWhereInput => ({
  AND: [whereOrcamentosVisiveis(ctx), { numeroAutorizadoId, status: 'ENVIADO', arquivoId: { not: null } }],
});

export default rota({
  GET: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) => {
      exigir(ctx, 'atendimento.ver');
      const { numero } = await numeroDaConversa(await carregarConversa(ctx, idDaRota(req)));
      if (!numero) return [];
      const lista = await prisma.orcamento.findMany({
        where: doCliente(ctx, numero.id),
        orderBy: { enviadoEm: { sort: 'desc', nulls: 'last' } },
        take: 20,
        include: { numeroAutorizado: { select: { nome: true } } },
      });
      return lista.map(orcamentoResumo);
    },
  },

  // { orcamentoId } — manda o PDF nesta conversa. Não grava nada no Sankhya.
  POST: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) => {
      exigir(ctx, 'atendimento.responder');
      const conversa = await carregarConversa(ctx, idDaRota(req));
      if (conversa.status !== 'ATIVO') throw new ErroHttp(400, 'Assuma o atendimento antes de responder.');
      exigirDonoOuGestor(ctx, conversa);
      const orcamentoId = inteiroOpcional(req.body?.orcamentoId, 'Orçamento');
      if (!orcamentoId) throw new ErroHttp(400, 'Escolha o orçamento.');
      const { numero, contato } = await numeroDaConversa(conversa);
      const o = numero && (await prisma.orcamento.findFirst({ where: { AND: [{ id: orcamentoId }, doCliente(ctx, numero.id)] } }));
      if (!o || !o.arquivoId) throw new ErroHttp(404, 'Orçamento não encontrado.');
      const motivo = await motivoParaNaoEnviar({ ...conversa, contato }, new Date());
      if (motivo) throw new ErroHttp(400, motivo);
      await enfileirar({
        conversaId: conversa.id,
        origem: 'OPERADOR',
        autorId: ctx.usuario.id,
        conteudo: { tipo: 'midia', midia: 'documento', arquivoId: o.arquivoId, legenda: `Orçamento nº ${o.nunota}` },
      });
      auditar(req, ctx, 'reenviar', 'orcamento', String(o.id), { conversaId: conversa.id });
      return { ok: true };
    },
  },
});
