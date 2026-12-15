import { auditar, empresaDa, ErroHttp, filtroFiliais, idDaRota, rota, texto } from '../../../lib/api';
import { prisma } from '../../../lib/prisma';

export default rota({
  // Contato + atendimentos anteriores (para o modal de histórico)
  GET: {
    permissao: 'atendimento.ver',
    executar: async (req, ctx) => {
      const contato = await prisma.contato.findFirst({
        where: { id: idDaRota(req), empresaId: empresaDa(ctx) },
        include: {
          conversas: {
            where: { status: 'FINALIZADO', ...filtroFiliais(ctx) },
            orderBy: { abertaEm: 'desc' },
            take: 30,
            select: {
              id: true,
              protocolo: true,
              status: true,
              resumo: true,
              abertaEm: true,
              finalizadaEm: true,
              operador: { select: { nome: true } },
              mensagens: {
                where: { interna: false },
                orderBy: { id: 'asc' },
                take: 100,
                select: { id: true, texto: true, origem: true, criadoEm: true, autor: { select: { nome: true } } },
              },
            },
          },
        },
      });
      if (!contato) throw new ErroHttp(404, 'Contato não encontrado.');
      return contato;
    },
  },

  PUT: {
    permissao: 'contatos.gerenciar',
    executar: async (req, ctx) => {
      const id = idDaRota(req);
      await prisma.contato.findFirstOrThrow({ where: { id, empresaId: empresaDa(ctx) } });
      const tags = req.body?.tags;
      if (tags !== undefined && (!Array.isArray(tags) || tags.some((t) => typeof t !== 'string' || t.length > 40))) {
        throw new ErroHttp(400, 'Etiquetas inválidas.');
      }
      const dados = {
        nome: texto(req.body?.nome, { max: 120, nome: 'Nome' }),
        email: texto(req.body?.email, { max: 150, nome: 'E-mail' }),
        documento: texto(req.body?.documento, { max: 30, nome: 'Documento' }),
        empresaContato: texto(req.body?.empresaContato, { max: 150, nome: 'Empresa' }),
        notas: req.body?.notas === '' ? null : texto(req.body?.notas, { max: 2000, nome: 'Anotações' }),
        tags: tags as string[] | undefined,
      };
      const contato = await prisma.contato.update({ where: { id }, data: dados });
      auditar(req, ctx, 'editar', 'contato', id);
      return contato;
    },
  },
});
