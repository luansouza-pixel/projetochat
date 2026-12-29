import { Prisma } from '@prisma/client';
import { motivoSemAcesso } from '../../../../lib/acesso/verificar';
import { auditar, empresaDa, ErroHttp, exigir, idDaRota, inteiroOpcional, rota, texto } from '../../../../lib/api';
import {
  camposListaConversa,
  carregarConversa,
  conversaParaTela,
  exigirDonoOuGestor,
  registrarEventoSistema,
} from '../../../../lib/conversas';
import { garantirDaEmpresa } from '../../../../lib/dados';
import { fluxoDoCanal } from '../../../../lib/fluxo/executar';
import { prisma } from '../../../../lib/prisma';

/** Canal com fluxo ligado e publicado: dá para devolver a conversa ao bot */
async function temFluxo(canalId: number | null) {
  const canal = canalId ? await prisma.canal.findUnique({ where: { id: canalId }, select: { empresaId: true, fluxoId: true } }) : null;
  return Boolean(canal && (await fluxoDoCanal(canal)));
}

export default rota({
  GET: {
    permissao: 'atendimento.ver',
    executar: async (req, ctx) => {
      const conversa = await carregarConversa(ctx, idDaRota(req));
      const detalhe = await prisma.conversa.findUniqueOrThrow({
        where: { id: conversa.id },
        select: {
          ...camposListaConversa,
          resumo: true,
          contato: { select: { id: true, nome: true, telefone: true, email: true, documento: true, empresaContato: true, notas: true, tags: true } },
        },
      });
      return { ...conversaParaTela(detalhe), podeRetomarBot: conversa.status === 'ATIVO' && (await temFluxo(conversa.canalId)) };
    },
  },

  // { acao: 'assumir' | 'devolver_bot' | 'finalizar' | 'transferir' | 'lida', departamentoId?, operadorId?, resumo? }
  PATCH: {
    permissao: 'atendimento.ver',
    executar: async (req, ctx) => {
      const conversa = await carregarConversa(ctx, idDaRota(req));
      const acao = req.body?.acao;
      const agora = new Date();

      if (acao === 'lida') {
        await prisma.conversa.update({ where: { id: conversa.id }, data: { naoLidas: 0 } });
        return { ok: true };
      }

      if (acao === 'assumir') {
        exigir(ctx, 'atendimento.responder');
        // Conversa ainda no bot pode ser de quem não ativou o código: não há o que responder a ele
        if (conversa.status === 'BOT') {
          const contato = await prisma.contato.findUniqueOrThrow({ where: { id: conversa.contatoId }, select: { telefone: true } });
          const motivo = await motivoSemAcesso(conversa.empresaId, contato.telefone);
          if (motivo) throw new ErroHttp(400, motivo);
        }
        // updateMany com status na condição evita dois operadores assumirem ao mesmo tempo
        const { count } = await prisma.conversa.updateMany({
          where: { id: conversa.id, status: { in: ['FILA', 'BOT'] } },
          data: { status: 'ATIVO', operadorId: ctx.usuario.id, assumidaEm: agora, naoLidas: 0 },
        });
        if (count === 0) throw new ErroHttp(409, 'Esta conversa já foi assumida por outro operador.');
        await registrarEventoSistema(conversa.id, `Atendimento assumido por ${ctx.usuario.nome}`);
        auditar(req, ctx, 'assumir', 'conversa', conversa.id);
        return { ok: true };
      }

      // Retomar bot: o fluxo recomeça do início na próxima mensagem do cliente
      if (acao === 'devolver_bot') {
        exigir(ctx, 'atendimento.responder');
        exigirDonoOuGestor(ctx, conversa);
        if (!(await temFluxo(conversa.canalId))) throw new ErroHttp(400, 'O canal desta conversa não tem um fluxo do bot ligado e publicado.');
        // O atendente continua ligado à conversa, para seguir vendo o que o bot faz
        const { count } = await prisma.conversa.updateMany({ where: { id: conversa.id, status: 'ATIVO' }, data: { status: 'BOT', fluxoEstado: Prisma.DbNull } });
        if (count === 0) throw new ErroHttp(409, 'Esta conversa não está mais em atendimento.');
        await registrarEventoSistema(conversa.id, `Bot retomado por ${ctx.usuario.nome}`);
        auditar(req, ctx, 'devolver_bot', 'conversa', conversa.id);
        return { ok: true };
      }

      if (acao === 'finalizar') {
        exigir(ctx, 'atendimento.responder');
        exigirDonoOuGestor(ctx, conversa);
        if (conversa.status === 'FINALIZADO') throw new ErroHttp(400, 'Conversa já finalizada.');
        await prisma.conversa.update({
          where: { id: conversa.id },
          data: { status: 'FINALIZADO', finalizadaEm: agora, resumo: texto(req.body?.resumo, { max: 1000, nome: 'Resumo' }) },
        });
        await registrarEventoSistema(conversa.id, `Atendimento finalizado por ${ctx.usuario.nome}`);
        auditar(req, ctx, 'finalizar', 'conversa', conversa.id);
        return { ok: true };
      }

      if (acao === 'transferir') {
        exigir(ctx, 'atendimento.responder');
        exigirDonoOuGestor(ctx, conversa);
        const empresaId = empresaDa(ctx);
        const departamentoId = inteiroOpcional(req.body?.departamentoId, 'Departamento');
        const operadorId = inteiroOpcional(req.body?.operadorId, 'Operador');
        if (!departamentoId && !operadorId) throw new ErroHttp(400, 'Informe o departamento ou o operador de destino.');
        await garantirDaEmpresa('departamento', empresaId, [departamentoId]);

        let destino = '';
        if (operadorId) {
          const op = await prisma.usuario.findFirst({ where: { id: operadorId, empresaId, ativo: true } });
          if (!op) throw new ErroHttp(400, 'Operador de destino inválido.');
          destino = op.nome;
        }
        if (departamentoId) {
          const dep = await prisma.departamento.findUniqueOrThrow({ where: { id: departamentoId } });
          destino = destino ? `${destino} (${dep.nome})` : dep.nome;
        }

        await prisma.conversa.update({
          where: { id: conversa.id },
          data: operadorId
            ? { status: 'ATIVO', operadorId, departamentoId: departamentoId ?? conversa.departamentoId, assumidaEm: agora }
            : { status: 'FILA', operadorId: null, departamentoId },
        });
        await registrarEventoSistema(conversa.id, `Transferido por ${ctx.usuario.nome} para ${destino}`);
        auditar(req, ctx, 'transferir', 'conversa', conversa.id, { departamentoId: departamentoId ?? null, operadorId: operadorId ?? null });
        return { ok: true };
      }

      throw new ErroHttp(400, 'Ação inválida.');
    },
  },
});
