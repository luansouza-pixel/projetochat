import { empresaDa, filtroFiliais, rota } from '../../lib/api';
import { prisma } from '../../lib/prisma';

// Indicadores em tempo real para a tela de Supervisão.
export default rota({
  GET: {
    permissao: 'supervisao.ver',
    executar: async (_req, ctx) => {
      const empresaId = empresaDa(ctx);
      const base = { empresaId, ...filtroFiliais(ctx) };
      const inicioDia = new Date();
      inicioDia.setHours(0, 0, 0, 0);

      const [porStatus, finalizadasHoje, mensagensHoje, assumidasHoje, operadores, porOperador, filaPorDepartamento, departamentos] =
        await Promise.all([
          prisma.conversa.groupBy({ by: ['status'], where: { ...base, status: { in: ['BOT', 'FILA', 'ATIVO'] } }, _count: { _all: true } }),
          prisma.conversa.count({ where: { ...base, status: 'FINALIZADO', finalizadaEm: { gte: inicioDia } } }),
          prisma.mensagem.count({ where: { interna: false, criadoEm: { gte: inicioDia }, conversa: base } }),
          prisma.conversa.findMany({
            where: { ...base, assumidaEm: { gte: inicioDia } },
            select: { abertaEm: true, assumidaEm: true },
          }),
          prisma.usuario.findMany({
            where: { empresaId, ativo: true, superAdmin: false },
            select: { id: true, nome: true, ultimoAcesso: true, perfil: { select: { nome: true } } },
            orderBy: { nome: 'asc' },
          }),
          prisma.conversa.groupBy({
            by: ['operadorId', 'status'],
            where: { ...base, operadorId: { not: null }, OR: [{ status: 'ATIVO' }, { status: 'FINALIZADO', finalizadaEm: { gte: inicioDia } }] },
            _count: { _all: true },
          }),
          prisma.conversa.groupBy({ by: ['departamentoId'], where: { ...base, status: 'FILA' }, _count: { _all: true } }),
          prisma.departamento.findMany({ where: { empresaId }, select: { id: true, nome: true } }),
        ]);

      const contagem = Object.fromEntries(porStatus.map((s) => [s.status, s._count._all]));
      const esperas = assumidasHoje
        .filter((c) => c.assumidaEm)
        .map((c) => (c.assumidaEm!.getTime() - c.abertaEm.getTime()) / 60000);
      const esperaMediaMin = esperas.length ? Math.round((esperas.reduce((a, b) => a + b, 0) / esperas.length) * 10) / 10 : 0;
      const nomeDep = new Map(departamentos.map((d) => [d.id, d.nome]));

      return {
        bot: contagem.BOT || 0,
        fila: contagem.FILA || 0,
        ativos: contagem.ATIVO || 0,
        finalizadasHoje,
        mensagensHoje,
        esperaMediaMin,
        operadores: operadores.map((o) => ({
          ...o,
          perfil: o.perfil?.nome || '-',
          ativos: porOperador.find((p) => p.operadorId === o.id && p.status === 'ATIVO')?._count._all || 0,
          finalizadasHoje: porOperador.find((p) => p.operadorId === o.id && p.status === 'FINALIZADO')?._count._all || 0,
        })),
        filaPorDepartamento: filaPorDepartamento.map((f) => ({
          departamento: f.departamentoId ? nomeDep.get(f.departamentoId) || '?' : 'Sem departamento',
          quantidade: f._count._all,
        })),
      };
    },
  },
});
