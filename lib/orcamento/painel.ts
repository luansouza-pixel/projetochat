import type { Prisma } from '@prisma/client';
import { empresaDa, ErroHttp } from '../api';
import type { Contexto } from '../auth';
import { lerConfig } from '../erp/mapear';
import { situacaoParceiro } from '../erp/parceiro';
import { prisma } from '../prisma';
import { abrirCarrinho, adicionarItem, cancelarCarrinho, carrinhoAberto, ErroOrcamento, removerItem, type CarrinhoComItens } from './carrinho';
import { confirmarOrcamento } from './confirmar';
import { gerarPdfDoOrcamento } from './conversa';

// Orçamento montado pela tela de Estoque, em nome de um instalador: o mesmo carrinho (Orcamento em RASCUNHO)
// e a mesma gravação no Sankhya do WhatsApp, sem conversa. Valem as mesmas regras (modo de teste, parceiro ativo).

const QTD_MAXIMA = 99999;

/** Números que o usuário enxerga: da empresa e, com filiais restritas, sem filial ou de uma das suas */
function numerosVisiveis(ctx: Contexto): Prisma.NumeroAutorizadoWhereInput {
  const base: Prisma.NumeroAutorizadoWhereInput = { empresaId: empresaDa(ctx), ativo: true, ativadoEm: { not: null }, codParc: { not: null } };
  if (ctx.filiais === null) return base;
  return { ...base, OR: [{ filialId: null }, { filialId: { in: ctx.filiais } }] };
}

export async function instaladoresParaOrcamento(ctx: Contexto): Promise<{ id: number; nome: string; codParc: number; testador: boolean }[]> {
  const numeros = await prisma.numeroAutorizado.findMany({
    where: numerosVisiveis(ctx),
    orderBy: { nome: 'asc' },
    select: { id: true, nome: true, codParc: true, testador: true },
  });
  return numeros.map((n) => ({ id: n.id, nome: n.nome, codParc: n.codParc!, testador: n.testador }));
}

async function numeroDoPainel(ctx: Contexto, numeroAutorizadoId: number) {
  const n = await prisma.numeroAutorizado.findFirst({ where: { AND: [{ id: numeroAutorizadoId }, numerosVisiveis(ctx)] } });
  if (!n) throw new ErroHttp(404, 'Instalador não encontrado.');
  return n;
}

/** Carrinho aberto do instalador; o que está sendo montado pelo WhatsApp não é mexido daqui */
export async function carrinhoDoPainel(ctx: Contexto, numeroAutorizadoId: number): Promise<CarrinhoComItens | null> {
  await numeroDoPainel(ctx, numeroAutorizadoId);
  const c = await carrinhoAberto(empresaDa(ctx), numeroAutorizadoId);
  if (c && c.conversaId !== null) throw new ErroOrcamento(`Este instalador está montando o orçamento #${c.id} pelo WhatsApp. Termine ou cancele por lá.`);
  return c;
}

export async function adicionarPeloPainel(
  ctx: Contexto,
  numeroAutorizadoId: number,
  item: { codProd: number; descricao: string; unidade: string | null; quantidade: number },
): Promise<void> {
  if (!Number.isFinite(item.quantidade) || item.quantidade <= 0 || item.quantidade > QTD_MAXIMA) throw new ErroOrcamento('Quantidade inválida.');
  if (!Number.isInteger(item.codProd) || item.codProd <= 0) throw new ErroOrcamento('Produto inválido.');
  const n = await numeroDoPainel(ctx, numeroAutorizadoId);
  const c = (await carrinhoDoPainel(ctx, numeroAutorizadoId)) ?? (await abrirCarrinho({ empresaId: n.empresaId, numeroAutorizadoId, conversaId: null, codParc: n.codParc }));
  await adicionarItem(c.id, item, n.empresaId);
}

export async function removerPeloPainel(ctx: Contexto, numeroAutorizadoId: number, codProd: number): Promise<void> {
  const c = await carrinhoDoPainel(ctx, numeroAutorizadoId);
  if (c) await removerItem(c.id, codProd, c.empresaId);
}

export async function cancelarPeloPainel(ctx: Contexto, numeroAutorizadoId: number): Promise<void> {
  const c = await carrinhoDoPainel(ctx, numeroAutorizadoId);
  if (c) await cancelarCarrinho(c.id, c.empresaId);
}

export async function gravarPeloPainel(
  ctx: Contexto,
  numeroAutorizadoId: number,
  cliente: { nome?: string; telefone?: string },
  agora: Date,
): Promise<{ id: number; nunota: number; arquivoId: number | null }> {
  const n = await numeroDoPainel(ctx, numeroAutorizadoId);
  const c = await carrinhoDoPainel(ctx, numeroAutorizadoId);
  if (!c || c.itens.length === 0) throw new ErroOrcamento('Adicione ao menos um produto ao orçamento.');

  const integracao = await prisma.integracaoErp.findUnique({ where: { empresaId: n.empresaId } });
  if (integracao && lerConfig(integracao.config).sankhya.orcamento.modoTeste && !n.testador) throw new ErroOrcamento('Modo de teste: só instaladores marcados como testador.');
  const situacao = await situacaoParceiro(n.empresaId, n.codParc!, { semCache: true });
  if (situacao === 'inativo') throw new ErroOrcamento('Parceiro inativo ou bloqueado no Sankhya.');
  if (situacao === 'desconhecido') throw new ErroOrcamento('Não foi possível conferir o parceiro no Sankhya. Tente de novo.');

  await prisma.orcamento.updateMany({
    where: { id: c.id, status: 'RASCUNHO' },
    data: { clienteNome: cliente.nome?.trim().slice(0, 120) || null, clienteTelefone: cliente.telefone?.trim().slice(0, 30) || null },
  });
  const o = await confirmarOrcamento(c.id, agora);
  if (o.status !== 'ENVIADO' || !o.nunota) throw new ErroOrcamento(o.erro ?? 'O Sankhya não confirmou a gravação do orçamento.');
  const arquivoId = await gerarPdfDoOrcamento(o.id, n.nome).catch((e) => (console.error('[orcamento] PDF:', (e as Error).message), null));
  return { id: o.id, nunota: o.nunota, arquivoId };
}
