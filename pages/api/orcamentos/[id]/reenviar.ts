import { auditar, ErroHttp, idDaRota, rota } from '../../../../lib/api';
import { whereOrcamentosVisiveis } from '../../../../lib/orcamento/api';
import { prisma } from '../../../../lib/prisma';
import { enfileirar, motivoParaNaoEnviar } from '../../../../lib/whatsapp/fila';

// POST — põe o PDF do orçamento de novo na fila da conversa do instalador (janela de 24 h e canal valem como em qualquer envio).
export default rota({
  POST: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) => {
      // Reenviar é mandar mensagem: precisa também poder responder conversas
      if (!ctx.permissoes.has('atendimento.responder')) throw new ErroHttp(403, 'Você não tem permissão para enviar mensagens.');
      const o = await prisma.orcamento.findFirst({ where: { AND: [{ id: idDaRota(req) }, whereOrcamentosVisiveis(ctx)] } });
      if (!o) throw new ErroHttp(404, 'Orçamento não encontrado.');
      if (o.status !== 'ENVIADO') throw new ErroHttp(400, 'Só orçamentos enviados podem ser reenviados.');
      if (!o.conversaId) throw new ErroHttp(400, 'Orçamento sem conversa de WhatsApp: não há para quem reenviar.');
      if (!o.arquivoId) throw new ErroHttp(400, 'Orçamento sem PDF.');
      // Como numa resposta do atendente: mostra na hora por que não vai sair (fora da janela de 24 h, número sem acesso...)
      const conversa = await prisma.conversa.findUniqueOrThrow({ where: { id: o.conversaId }, include: { contato: { select: { telefone: true } } } });
      const motivo = await motivoParaNaoEnviar(conversa, new Date());
      if (motivo) throw new ErroHttp(400, motivo);
      await enfileirar({
        conversaId: o.conversaId,
        origem: 'OPERADOR',
        autorId: ctx.usuario.id,
        conteudo: { tipo: 'midia', midia: 'documento', arquivoId: o.arquivoId, legenda: `Orçamento nº ${o.nunota}` },
      });
      auditar(req, ctx, 'reenviar', 'orcamento', String(o.id), {});
      return { ok: true };
    },
  },
});
