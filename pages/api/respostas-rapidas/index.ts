import { auditar, empresaDa, ErroHttp, rota, texto } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';
import { lerAtalho, MSG_ATALHO } from '../../../lib/respostasRapidas';

export default rota({
  // Quem atende usa a lista no chat
  GET: {
    permissao: ['atendimento.responder', 'atendimento.transferir'],
    executar: async (_req, ctx) =>
      prisma.respostaRapida.findMany({ where: { empresaId: empresaDa(ctx) }, orderBy: { atalho: 'asc' }, select: { id: true, atalho: true, texto: true } }),
  },
  // { atalho, texto } — gestores do atendimento
  POST: {
    permissao: 'atendimento.transferir',
    executar: async (req, ctx, res) => {
      const atalho = lerAtalho(req.body?.atalho);
      if (!atalho) throw new ErroHttp(400, MSG_ATALHO);
      const conteudo = texto(req.body?.texto, { obrigatorio: true, max: 2000, nome: 'Texto' });
      const resposta = await prisma.respostaRapida.create({ data: { empresaId: empresaDa(ctx), atalho, texto: conteudo }, select: { id: true, atalho: true, texto: true } });
      auditar(req, ctx, 'criar', 'resposta_rapida', resposta.id, { atalho });
      res.status(201);
      return resposta;
    },
  },
});
