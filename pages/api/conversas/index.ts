import { Prisma } from '@prisma/client';
import { inteiroOpcional, rota, texto } from '../../../lib/api';
import { camposListaConversa, conversaParaTela, lerStatus, whereVisivel } from '../../../lib/conversas';
import { prisma } from '../../../lib/prisma';

export default rota({
  // GET /api/conversas?status=FILA|ATIVO|FINALIZADO|BOT&busca=&filialId=&comBot=1 (com ATIVO: inclui as que estão com o bot)
  GET: {
    permissao: 'atendimento.ver',
    executar: async (req, ctx) => {
      const visivel = await whereVisivel(ctx);
      const status = lerStatus(req.query.status) ?? 'ATIVO';
      const busca = texto(req.query.busca, { max: 100 });
      const filialId = inteiroOpcional(req.query.filialId, 'Filial');

      const filtros: Prisma.ConversaWhereInput[] = [visivel, status === 'ATIVO' && req.query.comBot === '1' ? { status: { in: ['ATIVO', 'BOT'] } } : { status }];
      if (filialId) filtros.push({ filialId });
      if (busca) {
        const digitos = busca.replace(/\D/g, '');
        filtros.push({
          OR: [
            { contato: { nome: { contains: busca, mode: 'insensitive' } } },
            { protocolo: { contains: busca, mode: 'insensitive' } },
            ...(digitos ? [{ contato: { telefone: { contains: digitos } } }] : []),
          ],
        });
      }
      // Operador sem "ver todas": na aba Ativos só as próprias
      if (status === 'ATIVO' && !ctx.permissoes.has('atendimento.todas')) filtros.push({ operadorId: ctx.usuario.id });

      const minhas: Prisma.ConversaWhereInput = ctx.permissoes.has('atendimento.todas') ? {} : { operadorId: ctx.usuario.id };
      const [conversas, porStatus, naoLidas] = await Promise.all([
        prisma.conversa.findMany({
          where: { AND: filtros },
          select: camposListaConversa,
          orderBy: { ultimaMensagemEm: 'desc' },
          take: 200,
        }),
        prisma.conversa.groupBy({
          by: ['status'],
          where: {
            AND: [
              visivel,
              { status: { in: ['FILA', 'ATIVO', 'BOT'] } },
              ...(ctx.permissoes.has('atendimento.todas') ? [] : [{ OR: [{ status: 'FILA' as const }, { operadorId: ctx.usuario.id }] }]),
            ],
          },
          _count: { _all: true },
        }),
        // Pendência da aba Ativos: cliente esperando resposta de um atendente
        prisma.conversa.count({ where: { AND: [visivel, minhas, { status: 'ATIVO', naoLidas: { gt: 0 } }] } }),
      ]);

      const contagem = Object.fromEntries(porStatus.map((s) => [s.status, s._count._all]));
      return { conversas: conversas.map(conversaParaTela), contagem, naoLidas };
    },
  },
});
