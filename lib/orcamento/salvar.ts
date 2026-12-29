import { Prisma } from '@prisma/client';
import { empresaDa, ErroHttp, texto } from '../api';
import type { Contexto } from '../auth';
import { carregarConversa, numeroDaConversa } from '../conversas';
import { produtosPorCodigo } from '../erp/consultar';
import { tabelaDoEstado } from '../erp/mapear';
import { situacaoParceiro } from '../erp/parceiro';
import { prisma } from '../prisma';
import { whereNumerosVisiveis } from './api';
import { LIMITE_ITENS } from './carrinho';
import { gerarPdfDoOrcamento } from './gerarPdf';

// Orçamento feito pela equipe no painel: preços lidos do ERP na hora de salvar e guardados aqui (status SALVO).
// Nada é gravado no Sankhya.

const QTD_MAXIMA = 99999;
const DIA_MS = 24 * 3600 * 1000;

export type CorpoOrcamento = { numeroId?: unknown; tabela?: unknown; clienteNome?: unknown; clienteTelefone?: unknown; conversaId?: unknown; itens?: unknown };

/** O preço de algum item mudou no ERP depois que a tela mostrou */
export class PrecoMudou extends Error {
  constructor(public precos: Record<string, number>) {
    super('O preço mudou no ERP. Confira os valores e salve de novo.');
  }
}

function lerItens(valor: unknown): { codigo: string; quantidade: number; precoVisto: number | null }[] {
  if (!Array.isArray(valor) || !valor.length) throw new ErroHttp(400, 'Adicione ao menos um produto ao orçamento.');
  if (valor.length > LIMITE_ITENS) throw new ErroHttp(400, `O orçamento aceita até ${LIMITE_ITENS} produtos.`);
  const itens = valor.map((v) => {
    const i = (v ?? {}) as Record<string, unknown>;
    const codigo = String(i.codigo ?? '').trim();
    const quantidade = Number(i.quantidade);
    if (!/^[1-9]\d{0,9}$/.test(codigo)) throw new ErroHttp(400, 'Produto inválido.');
    if (!Number.isFinite(quantidade) || Math.round(quantidade * 1000) <= 0 || quantidade > QTD_MAXIMA) throw new ErroHttp(400, `Quantidade inválida no produto ${codigo}.`);
    return { codigo, quantidade: Math.round(quantidade * 1000) / 1000, precoVisto: typeof i.precoVisto === 'number' ? i.precoVisto : null };
  });
  if (new Set(itens.map((i) => i.codigo)).size !== itens.length) throw new ErroHttp(400, 'O mesmo produto aparece duas vezes.');
  return itens;
}

export async function criarOrcamento(ctx: Contexto, corpo: CorpoOrcamento, agora: Date) {
  const empresaId = empresaDa(ctx);
  const itens = lerItens(corpo.itens);
  const clienteNome = texto(corpo.clienteNome, { max: 120, nome: 'Cliente' });
  const clienteTelefone = texto(corpo.clienteTelefone, { max: 30, nome: 'Telefone do cliente' });
  const numero = await prisma.numeroAutorizado.findFirst({
    where: { AND: [{ id: Number(corpo.numeroId) || 0 }, whereNumerosVisiveis(ctx)] },
    include: { filial: { select: { uf: true, codigo: true } } },
  });
  if (!numero) throw new ErroHttp(404, 'Instalador não encontrado.');

  let conversaId: number | null = null;
  if (corpo.conversaId) {
    const conversa = await carregarConversa(ctx, Number(corpo.conversaId) || 0);
    if ((await numeroDaConversa(conversa)).numero?.id !== numero.id) throw new ErroHttp(400, 'Esta conversa é de outro instalador.');
    conversaId = conversa.id;
  }
  if (numero.codParc && (await situacaoParceiro(empresaId, numero.codParc)) === 'inativo') throw new ErroHttp(400, 'Parceiro inativo ou bloqueado no Sankhya.');

  const { produtos, config } = await produtosPorCodigo(empresaId, itens.map((i) => i.codigo));
  if (!config.tabelas.some((t) => t.codigo === corpo.tabela)) throw new ErroHttp(400, 'Escolha a tabela de preço.');
  const tabela = tabelaDoEstado(config.tabelas, String(corpo.tabela), numero.filial?.uf);
  if (!tabela) {
    const uf = numero.filial?.uf;
    throw new ErroHttp(400, uf ? `Não há tabela de preço para o estado ${uf}.` : 'Escolha a filial deste instalador em Números autorizados: ela define a tabela de preço.');
  }

  const mudaram: Record<string, number> = {};
  const linhas = itens.map((item, ordem) => {
    const p = produtos.get(item.codigo);
    if (!p) throw new ErroHttp(400, `Produto ${item.codigo} não encontrado ou inativo no ERP.`);
    const preco = p.precos[tabela.codigo];
    if (preco === null || preco === undefined || preco <= 0) throw new ErroHttp(400, `${p.nome} está sem preço na tabela ${tabela.nome}.`);
    if (item.precoVisto !== null && Math.abs(item.precoVisto - preco) >= 0.005) mudaram[item.codigo] = preco;
    const unitario = new Prisma.Decimal(preco);
    return { codProd: Number(item.codigo), descricao: p.nome, unidade: p.unidade, quantidade: new Prisma.Decimal(item.quantidade), precoUnitario: unitario, total: unitario.mul(item.quantidade).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP), ordem: ordem + 1 };
  });
  if (Object.keys(mudaram).length) throw new PrecoMudou(mudaram);

  const total = linhas.reduce((s, l) => s.add(l.total), new Prisma.Decimal(0));
  const o = await prisma.orcamento.create({
    data: {
      empresaId,
      numeroAutorizadoId: numero.id,
      conversaId,
      codParc: numero.codParc,
      status: 'SALVO',
      tabelaNome: tabela.nome,
      clienteNome: clienteNome || null,
      clienteTelefone: clienteTelefone || null,
      criadoPorId: ctx.usuario.id,
      totalProdutos: total,
      totalNota: total,
      validoAte: new Date(agora.getTime() + config.sankhya.orcamento.validadeDias * DIA_MS),
      criadoEm: agora,
      itens: { create: linhas },
    },
  });
  // Sem PDF o orçamento continua valendo: ele é gerado de novo ao enviar
  const arquivoId = await gerarPdfDoOrcamento(o.id).catch((e) => (console.error('[orcamento] PDF:', (e as Error).message), null));
  return { id: o.id, numero: o.id, total: total.toNumber(), arquivoId };
}
