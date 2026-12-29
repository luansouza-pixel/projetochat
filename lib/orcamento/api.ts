import type { Prisma, SituacaoOrcamento, StatusOrcamento } from '@prisma/client';
import { empresaDa, ErroHttp } from '../api';
import type { Contexto } from '../auth';
import { prisma } from '../prisma';
import { numeroOrcamento, situacaoDoOrcamento, STATUS_PRONTOS } from './situacao';

// Apoio às rotas /api/orcamentos: o que o usuário enxerga (empresa + filiais do número) e os filtros da tela.

export const POR_PAGINA = 30;
const STATUS: StatusOrcamento[] = ['RASCUNHO', 'ENVIANDO', 'ENVIADO', 'ERRO', 'CONVERTIDO', 'EXPIRADO', 'CANCELADO', 'SALVO'];

/** Instaladores para quem o usuário pode fazer orçamento: ativos e, com filiais restritas, sem filial ou de uma das suas */
export function whereNumerosVisiveis(ctx: Contexto): Prisma.NumeroAutorizadoWhereInput {
  const base: Prisma.NumeroAutorizadoWhereInput = { empresaId: empresaDa(ctx), ativo: true };
  return ctx.filiais === null ? base : { ...base, OR: [{ filialId: null }, { filialId: { in: ctx.filiais } }] };
}

/** Mesma regra de situacaoDoOrcamento, para o banco */
const POR_SITUACAO: Record<SituacaoOrcamento, Prisma.OrcamentoWhereInput> = {
  PENDENTE: { situacao: 'PENDENTE', status: { notIn: ['RASCUNHO', 'CONVERTIDO', 'CANCELADO', 'EXPIRADO'] } },
  ATENDIDO: { OR: [{ status: 'CONVERTIDO' }, { situacao: 'ATENDIDO', status: { notIn: ['CANCELADO', 'EXPIRADO'] } }] },
  CANCELADO: { OR: [{ status: { in: ['CANCELADO', 'EXPIRADO'] } }, { situacao: 'CANCELADO', status: { not: 'CONVERTIDO' } }] },
};

export function lerSituacao(valor: unknown): SituacaoOrcamento {
  if (typeof valor !== 'string' || !Object.hasOwn(POR_SITUACAO, valor)) throw new ErroHttp(400, 'Situação inválida.');
  return valor as SituacaoOrcamento;
}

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

  if (query.situacao) filtros.push(POR_SITUACAO[lerSituacao(query.situacao)]);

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
    numero: numeroOrcamento(o),
    situacao: situacaoDoOrcamento(o),
    pronto: STATUS_PRONTOS.includes(o.status),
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

/** Cartões da tela de Orçamentos, só o que o usuário enxerga: pendentes de qualquer data, atendidos e total do mês corrente */
export async function resumoDoMes(ctx: Contexto, agora: Date) {
  const visiveis = whereOrcamentosVisiveis(ctx);
  const pendentes: Prisma.OrcamentoWhereInput = { AND: [visiveis, POR_SITUACAO.PENDENTE] };
  const doMes: Prisma.OrcamentoWhereInput = { AND: [visiveis, { criadoEm: { gte: inicioDoMes(agora) } }, { status: { in: STATUS_PRONTOS } }, { NOT: POR_SITUACAO.CANCELADO }] };
  const [qtdPendentes, valorPendente, atendidos, mes] = await Promise.all([
    prisma.orcamento.count({ where: pendentes }),
    prisma.orcamento.aggregate({ where: pendentes, _sum: { totalNota: true } }),
    prisma.orcamento.count({ where: { AND: [doMes, POR_SITUACAO.ATENDIDO] } }),
    prisma.orcamento.aggregate({ where: doMes, _sum: { totalNota: true } }),
  ]);
  return { pendentes: qtdPendentes, valorPendente: numero(valorPendente._sum.totalNota) ?? 0, atendidosNoMes: atendidos, totalNoMes: numero(mes._sum.totalNota) ?? 0 };
}
