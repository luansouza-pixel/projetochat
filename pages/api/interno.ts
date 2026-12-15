import { empresaDa, ErroHttp, inteiroOpcional, rota, texto } from '../../lib/api';
import { prisma } from '../../lib/prisma';

// Chat interno entre usuários da mesma empresa.
export default rota({
  // GET ?com=<usuarioId>  -> conversa com esse usuário (e marca como lida)
  // GET                   -> não lidas por remetente
  GET: {
    permissao: 'interno.usar',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const eu = ctx.usuario.id;
      const com = inteiroOpcional(req.query.com, 'Usuário');

      if (!com) {
        const naoLidas = await prisma.mensagemInterna.groupBy({
          by: ['remetenteId'],
          where: { empresaId, destinatarioId: eu, lida: false },
          _count: { _all: true },
        });
        return Object.fromEntries(naoLidas.map((n) => [n.remetenteId, n._count._all]));
      }

      const filtro = {
        empresaId,
        OR: [
          { remetenteId: eu, destinatarioId: com },
          { remetenteId: com, destinatarioId: eu },
        ],
      };
      const [mensagens] = await Promise.all([
        prisma.mensagemInterna.findMany({
          where: filtro,
          orderBy: { id: 'desc' },
          take: 200,
          select: { id: true, texto: true, remetenteId: true, criadoEm: true, remetente: { select: { nome: true } } },
        }),
        prisma.mensagemInterna.updateMany({ where: { empresaId, remetenteId: com, destinatarioId: eu, lida: false }, data: { lida: true } }),
      ]);
      return mensagens.reverse();
    },
  },

  // { destinatarioId, texto }
  POST: {
    permissao: 'interno.usar',
    executar: async (req, ctx, res) => {
      const empresaId = empresaDa(ctx);
      const destinatarioId = inteiroOpcional(req.body?.destinatarioId, 'Destinatário');
      if (!destinatarioId || destinatarioId === ctx.usuario.id) throw new ErroHttp(400, 'Destinatário inválido.');
      const destino = await prisma.usuario.findFirst({ where: { id: destinatarioId, empresaId, ativo: true } });
      if (!destino) throw new ErroHttp(400, 'Destinatário inválido.');

      const mensagem = await prisma.mensagemInterna.create({
        data: {
          empresaId,
          remetenteId: ctx.usuario.id,
          destinatarioId,
          texto: texto(req.body?.texto, { obrigatorio: true, max: 4000, nome: 'Mensagem' }),
        },
        select: { id: true, texto: true, remetenteId: true, criadoEm: true, remetente: { select: { nome: true } } },
      });
      res.status(201);
      return mensagem;
    },
  },
});
