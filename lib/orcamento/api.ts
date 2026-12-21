import type { Prisma, StatusOrcamento } from '@prisma/client';
import { empresaDa, ErroHttp } from '../api';
import type { Contexto } from '../auth';
import { prisma } from '../prisma';

// Apoio às rotas /api/orcamentos: o que o usuário enxerga (empresa + filiais do número) e os filtros da tela.

export const POR_PAGINA = 30;
const STATUS: StatusOrcamento[] = ['RASCUNHO', 'ENVIANDO', 'ENVIADO', 'ERRO', 'CONVERTIDO', 'EXPIRADO', 'CANCELADO'];

/** Orçamentos que o usuário pode ver: da empresa e, com filiais restritas, só de números dessas filiais (ou sem filial) */
export function whereOrcamentosVisiveis(ctx: Contexto): Prisma.OrcamentoWhereInput {
  const base: Prisma.OrcamentoWhereInput = { empresaId: empresaDa(ctx) };
  if (ctx.filiais === null) return base;
  return {
    ...base,
    OR: [{ numeroAutorizadoId: null }, { numeroAutorizado: { filialId: null } }, { numeroAutorizado: { filialId: { in: ctx.filiais } } }],
  };
}

/** Dia 'AAAA-MM-DD' no horário de Brasília */
function dia(valor: unknown, nome: string): Date | null {
  if (valor === undefined || valor === '') return null;
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) throw new ErroHttp(400, `${nome} inválida.`);
  const d = new Date(`${valor}T00:00:00-03:00`);
  if (Number.isNaN(d.getTime())) throw new ErroHttp(400, `${nome} inválida.`);
  return d;
}

/** Filtros da lista: status (padrão: tudo menos rascunho), parte do nome do instalador, só de teste e período (dias inteiros) */
export function filtrosDaLista(query: Record<string, unknown>): Prisma.OrcamentoWhereInput {
  const filtros: Prisma.OrcamentoWhereInput[] = [];
  const status = typeof query.status === 'string' ? query.status.toUpperCase() : '';
  if (status) {
    if (!STATUS.includes(status as StatusOrcamento)) throw new ErroHttp(400, 'Status inválido.');
    filtros.push({ status: status as StatusOrcamento });
  } else filtros.push({ status: { not: 'RASCUNHO' } });

  const cliente = typeof query.cliente === 'string' ? query.cliente.trim().slice(0, 80) : '';
  if (cliente) filtros.push({ clienteNome: { contains: cliente, mode: 'insensitive' } });

  const instalador = typeof query.instalador === 'string' ? query.instalador.trim().slice(0, 80) : '';
  if (instalador) filtros.push({ numeroAutorizado: { nome: { contains: instalador, mode: 'insensitive' } } });

  if (query.teste === '1') filtros.push({ teste: true });

  const de = dia(query.de, 'Data inicial');
  const ate = dia(query.ate, 'Data final');
  if (de) filtros.push({ criadoEm: { gte: de } });
  if (ate) filtros.push({ criadoEm: { lt: new Date(ate.getTime() + 24 * 3600 * 1000) } });
  return { AND: filtros };
}

export function paginaDa(query: Record<string, unknown>): number {
  const n = Number(query.pagina ?? 1);
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : 1;
}

const numero = (d: Prisma.Decimal | null) => (d === null ? null : d.toNumber());

export function orcamentoResumo(o: Prisma.OrcamentoGetPayload<{ include: { numeroAutorizado: { select: { nome: true } } } }>) {
  return {
    id: o.id,
    nunota: o.nunota,
    status: o.status,
    teste: o.teste,
    instalador: o.numeroAutorizado?.nome ?? null,
    clienteNome: o.clienteNome,
    totalNota: numero(o.totalNota),
    criadoEm: o.criadoEm,
    validoAte: o.validoAte,
  };
}

export const valorDecimal = numero;

/** 1º dia do mês corrente, 00:00 no horário de Brasília (UTC−3, sem horário de verão) */
export function inicioDoMes(agora: Date): Date {
  const local = new Date(agora.getTime() - 3 * 3600 * 1000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, 3));
}

/** Cartões da tela de Orçamentos: o mês corrente, só o que o usuário enxerga */
export async function resumoDoMes(ctx: Contexto, agora: Date) {
  const base: Prisma.OrcamentoWhereInput = { AND: [whereOrcamentosVisiveis(ctx), { criadoEm: { gte: inicioDoMes(agora) } }] };
  const enviado: Prisma.OrcamentoWhereInput = { AND: [base, { status: { in: ['ENVIADO', 'CONVERTIDO'] } }] };
  const [enviados, comErro, emMontagem, soma] = await Promise.all([
    prisma.orcamento.count({ where: enviado }),
    prisma.orcamento.count({ where: { AND: [base, { status: 'ERRO' }] } }),
    prisma.orcamento.count({ where: { AND: [base, { status: 'RASCUNHO' }] } }),
    prisma.orcamento.aggregate({ where: enviado, _sum: { totalNota: true } }),
  ]);
  return { enviados, comErro, emMontagem, totalEnviado: soma._sum.totalNota?.toNumber() ?? 0 };
}
