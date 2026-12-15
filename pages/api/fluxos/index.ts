import { auditar, empresaDa, rota, texto } from '../../../lib/api';
import { fluxoCompleto, fluxoResumo } from '../../../lib/fluxo/api';
import { modeloInstalador } from '../../../lib/fluxo/modelo';
import { prisma } from '../../../lib/prisma';

export default rota({
  // Lista (sem os passos): tela do fluxo e seletor de fluxo no formulário do canal
  GET: {
    permissao: ['config.fluxos', 'config.canais'],
    executar: async (_req, ctx) => {
      const lista = await prisma.fluxo.findMany({
        where: { empresaId: empresaDa(ctx) },
        orderBy: { nome: 'asc' },
        include: { canais: { select: { id: true, nome: true }, orderBy: { nome: 'asc' } } },
      });
      return lista.map(fluxoResumo);
    },
  },

  // { nome } — começa pelo modelo do instalador, sem publicar
  POST: {
    permissao: 'config.fluxos',
    executar: async (req, ctx, res) => {
      const empresaId = empresaDa(ctx);
      const nome = texto(req.body?.nome, { obrigatorio: true, max: 100, nome: 'Nome' });
      const fluxo = await prisma.fluxo.create({ data: { empresaId, nome, rascunho: modeloInstalador() } });
      auditar(req, ctx, 'criar', 'fluxo', fluxo.id, { nome });
      res.status(201);
      return fluxoCompleto(fluxo);
    },
  },
});
