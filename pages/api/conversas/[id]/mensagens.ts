import { ErroHttp, idDaRota, inteiroOpcional, rota, texto } from '../../../../lib/api';
import { carregarConversa, exigirDonoOuGestor } from '../../../../lib/conversas';
import { prisma } from '../../../../lib/prisma';
import { enfileirar, motivoParaNaoEnviar } from '../../../../lib/whatsapp/fila';

const camposMensagem = {
  id: true,
  direcao: true,
  origem: true,
  tipo: true,
  texto: true,
  midiaUrl: true,
  interna: true,
  status: true,
  erro: true,
  criadoEm: true,
  autor: { select: { id: true, nome: true } },
} as const;

/** "12,15,18" → [12, 15, 18] (no máximo 50; ignora o que não for id) */
function lerIds(valor: unknown): number[] {
  if (typeof valor !== 'string' || !valor) return [];
  return valor
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 50);
}

export default rota({
  // GET ?depois=<id>&acompanhar=<ids> — polling do chat: traz as novas e o estado atual das
  // mensagens enviadas que ainda podem mudar de status (pendente → enviada → entregue → lida/erro)
  GET: {
    permissao: 'atendimento.ver',
    executar: async (req, ctx) => {
      const conversa = await carregarConversa(ctx, idDaRota(req));
      const depois = inteiroOpcional(req.query.depois, 'depois');
      if (depois) {
        const acompanhar = lerIds(req.query.acompanhar);
        return prisma.mensagem.findMany({
          where: { conversaId: conversa.id, OR: [{ id: { gt: depois } }, ...(acompanhar.length ? [{ id: { in: acompanhar } }] : [])] },
          select: camposMensagem,
          orderBy: { id: 'asc' },
        });
      }
      const ultimas = await prisma.mensagem.findMany({
        where: { conversaId: conversa.id },
        select: camposMensagem,
        orderBy: { id: 'desc' },
        take: 200,
      });
      return ultimas.reverse();
    },
  },

  // { texto, interna? }
  POST: {
    permissao: 'atendimento.responder',
    executar: async (req, ctx, res) => {
      const conversa = await carregarConversa(ctx, idDaRota(req));
      const conteudo = texto(req.body?.texto, { obrigatorio: true, max: 4096, nome: 'Mensagem' });
      const interna = req.body?.interna === true;

      if (!interna) {
        if (conversa.status !== 'ATIVO') throw new ErroHttp(400, 'Assuma o atendimento antes de responder.');
        exigirDonoOuGestor(ctx, conversa);
        // Mostra na hora por que não vai sair (número sem acesso, fora da janela de 24h...)
        const contato = await prisma.contato.findUniqueOrThrow({ where: { id: conversa.contatoId }, select: { telefone: true } });
        const motivo = await motivoParaNaoEnviar({ ...conversa, contato }, new Date());
        if (motivo) throw new ErroHttp(400, motivo);
      }

      res.status(201);

      // Notas internas ficam só no painel
      if (interna) {
        return prisma.mensagem.create({
          data: { conversaId: conversa.id, direcao: 'SAIDA', origem: 'OPERADOR', texto: conteudo, autorId: ctx.usuario.id, interna, status: 'ENVIADA' },
          select: camposMensagem,
        });
      }

      // As demais entram na fila de saída do WhatsApp (lib/whatsapp/fila.ts)
      const { id } = await enfileirar({
        conversaId: conversa.id,
        origem: 'OPERADOR',
        conteudo: { tipo: 'texto', texto: conteudo },
        autorId: ctx.usuario.id,
      });
      return prisma.mensagem.findUniqueOrThrow({ where: { id }, select: camposMensagem });
    },
  },
});
