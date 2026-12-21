import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';

// Carrinho do orçamento pelo WhatsApp: é o próprio Orcamento em RASCUNHO, guardado por número autorizado.
// Só itens e quantidades; preço e total vêm do Sankhya quando o orçamento é confirmado.

export const LIMITE_ITENS = 30;

/** Erro com texto que o bot pode mostrar ao instalador */
export class ErroOrcamento extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroOrcamento';
  }
}

const comItens = { itens: { orderBy: { ordem: 'asc' } } } satisfies Prisma.OrcamentoInclude;
export type CarrinhoComItens = Prisma.OrcamentoGetPayload<{ include: typeof comItens }>;

/**
 * Rascunho mais recente do número (o carrinho em aberto), ou null.
 * soWhatsApp: ignora o carrinho montado pelo painel (sem conversa), que o WhatsApp nunca retoma.
 */
export function carrinhoAberto(empresaId: number, numeroAutorizadoId: number, opcoes: { soWhatsApp?: boolean } = {}): Promise<CarrinhoComItens | null> {
  return prisma.orcamento.findFirst({
    where: { empresaId, numeroAutorizadoId, status: 'RASCUNHO', ...(opcoes.soWhatsApp ? { conversaId: { not: null } } : {}) },
    orderBy: { id: 'desc' },
    include: comItens,
  });
}

export function abrirCarrinho(d: { empresaId: number; numeroAutorizadoId: number; conversaId: number | null; codParc: number | null }): Promise<CarrinhoComItens> {
  return prisma.orcamento.create({
    data: { empresaId: d.empresaId, numeroAutorizadoId: d.numeroAutorizadoId, conversaId: d.conversaId, codParc: d.codParc, status: 'RASCUNHO' },
    include: comItens,
  });
}

/** empresaId: quando informado, orçamento de outra empresa é tratado como inexistente */
async function emMontagem(orcamentoId: number, empresaId?: number) {
  const o = await prisma.orcamento.findFirst({ where: { id: orcamentoId, ...(empresaId ? { empresaId } : {}) }, select: { status: true } });
  if (!o || o.status !== 'RASCUNHO') throw new ErroOrcamento('Este orçamento não está mais em montagem.');
}

/** Adiciona o produto; se já está no carrinho, soma a quantidade. No máximo 30 produtos diferentes. */
export async function adicionarItem(
  orcamentoId: number,
  item: { codProd: number; descricao: string; unidade: string | null; quantidade: number },
  empresaId?: number,
): Promise<void> {
  if (!Number.isFinite(item.quantidade) || item.quantidade <= 0) throw new ErroOrcamento('Quantidade inválida.');
  await emMontagem(orcamentoId, empresaId);
  await prisma.$transaction(async (tx) => {
    const existente = await tx.orcamentoItem.findFirst({ where: { orcamentoId, codProd: item.codProd } });
    if (existente) {
      await tx.orcamentoItem.update({ where: { id: existente.id }, data: { quantidade: existente.quantidade.plus(item.quantidade) } });
      return;
    }
    const itens = await tx.orcamentoItem.aggregate({ where: { orcamentoId }, _count: true, _max: { ordem: true } });
    if (itens._count >= LIMITE_ITENS) throw new ErroOrcamento(`Limite de ${LIMITE_ITENS} itens por orçamento.`);
    await tx.orcamentoItem.create({
      data: {
        orcamentoId,
        codProd: item.codProd,
        descricao: item.descricao.slice(0, 200),
        unidade: item.unidade,
        quantidade: new Prisma.Decimal(item.quantidade),
        ordem: (itens._max.ordem ?? 0) + 1,
      },
    });
  });
}

export async function removerItem(orcamentoId: number, codProd: number, empresaId?: number): Promise<void> {
  await emMontagem(orcamentoId, empresaId);
  await prisma.orcamentoItem.deleteMany({ where: { orcamentoId, codProd } });
}

/** Desiste do carrinho (fica no histórico como CANCELADO) */
export async function cancelarCarrinho(orcamentoId: number, empresaId?: number): Promise<void> {
  await prisma.orcamento.updateMany({ where: { id: orcamentoId, ...(empresaId ? { empresaId } : {}), status: { in: ['RASCUNHO', 'ERRO'] } }, data: { status: 'CANCELADO' } });
}
