import type { Prisma } from '@prisma/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cifrar } from '../lib/cripto';
import { limparCacheParceiros } from '../lib/erp/parceiro';
import { esquecerSessoesSankhya } from '../lib/erp/sankhya';
import { abrirCarrinho } from '../lib/orcamento/carrinho';
import { prisma } from '../lib/prisma';
import handlerPainel from '../pages/api/orcamentos/painel';
import { autorizarNumero, chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin, sessaoCom } from './banco';
import { sankhyaFalso } from './sankhya-falso';

// Orçamento montado pela tela de Estoque: mesmo carrinho e mesma gravação do WhatsApp, sem conversa.

beforeEach(async () => {
  await limparBanco();
  limparCacheParceiros();
});
afterEach(() => vi.unstubAllGlobals());

const CABO = { codProd: 10234, descricao: 'CABO 2,5MM', unidade: 'RL', quantidade: 10 };
const FITA = { codProd: 555, descricao: 'FITA', unidade: 'UN', quantidade: 2.5 };

async function cenario(opcoes: { modoTeste?: boolean; testador?: boolean } = {}) {
  const { empresaId } = await criarEmpresaTeste();
  esquecerSessoesSankhya(empresaId);
  await prisma.integracaoErp.create({
    data: {
      empresaId,
      tipo: 'SANKHYA',
      ativo: true,
      config: { sankhya: { modo: 'oauth', orcamento: { topTeste: 999, topOrcamento: 900, modoTeste: opcoes.modoTeste ?? true, empresaPadrao: 1, validadeDias: 7 } } } as Prisma.InputJsonObject,
      credenciais: { token: cifrar('xt'), clientId: cifrar('cid'), clientSecret: cifrar('cs') },
    },
  });
  const matriz = await prisma.filial.create({ data: { empresaId, nome: 'Matriz', codigo: '1' } });
  const loja = await prisma.filial.create({ data: { empresaId, nome: 'Loja', codigo: '2' } });
  const joao = await autorizarNumero(empresaId, '5511988887777');
  await prisma.numeroAutorizado.update({ where: { id: joao.id }, data: { nome: 'João', codParc: 77, testador: opcoes.testador ?? true, filialId: matriz.id } });
  const semParceiro = await autorizarNumero(empresaId, '5511977776666');
  const { token } = await sessaoAdmin(empresaId);
  return { empresaId, token, joao: joao.id, semParceiro: semParceiro.id, filiais: { matriz: matriz.id, loja: loja.id } };
}

const post = (token: string, corpo: Record<string, unknown>) => chamarRota(handlerPainel, { metodo: 'POST', token, corpo });

test('lista só instaladores com parceiro', async () => {
  sankhyaFalso();
  const { token, joao } = await cenario();
  const r = await chamarRota(handlerPainel, { metodo: 'GET', token, query: {} });
  expect(r.status).toBe(200);
  expect((r.corpo as { instaladores: { id: number; nome: string; codParc: number }[] }).instaladores).toEqual([{ id: joao, nome: 'João', codParc: 77, testador: true }]);
});

test('monta e grava no Sankhya sem conversa', async () => {
  const s = sankhyaFalso();
  const { token, joao } = await cenario();
  expect((await post(token, { numero: joao, acao: 'adicionar', item: CABO })).status).toBe(200);
  const r1 = await post(token, { numero: joao, acao: 'adicionar', item: FITA });
  expect((r1.corpo as { carrinho: { itens: unknown[] } }).carrinho.itens).toHaveLength(2);

  const r = await post(token, { numero: joao, acao: 'gravar', cliente: { nome: 'Maria', telefone: '11 99999-0000' } });
  expect(r.status).toBe(200);
  expect(r.corpo).toMatchObject({ nunota: 5001 });
  const o = await prisma.orcamento.findFirstOrThrow({ where: { numeroAutorizadoId: joao } });
  expect(o).toMatchObject({ status: 'ENVIADO', nunota: 5001, conversaId: null, clienteNome: 'Maria' });
  expect(s.incluirNota).toBe(1);
});

test('recusa instalador com orçamento aberto pelo WhatsApp', async () => {
  sankhyaFalso();
  const { empresaId, token, joao } = await cenario();
  const { canalId } = { canalId: (await prisma.canal.findFirstOrThrow({ where: { empresaId } })).id };
  const contato = await prisma.contato.create({ data: { empresaId, nome: 'João', telefone: '5511988887777' } });
  const conversa = await prisma.conversa.create({ data: { empresaId, canalId, contatoId: contato.id, protocolo: 'P1', status: 'ATIVO' } });
  const doZap = await abrirCarrinho({ empresaId, numeroAutorizadoId: joao, conversaId: conversa.id, codParc: 77 });
  const r = await post(token, { numero: joao, acao: 'adicionar', item: CABO });
  expect(r.status).toBe(400);
  expect((r.corpo as { erro: string }).erro).toBe(`Este instalador está montando o orçamento #${doZap.id} pelo WhatsApp. Termine ou cancele por lá.`);
  expect(await prisma.orcamentoItem.count()).toBe(0);
});

test('modo de teste: não testador é recusado sem chamar o Sankhya', async () => {
  const s = sankhyaFalso();
  const { token, joao } = await cenario({ testador: false });
  await post(token, { numero: joao, acao: 'adicionar', item: CABO });
  const r = await post(token, { numero: joao, acao: 'gravar', cliente: {} });
  expect(r.status).toBe(400);
  expect((r.corpo as { erro: string }).erro).toBe('Modo de teste: só instaladores marcados como testador.');
  expect(s.incluirNota).toBe(0);
});

test('parceiro inativo é recusado', async () => {
  const s = sankhyaFalso({ parceiroAtivo: false });
  const { token, joao } = await cenario();
  await post(token, { numero: joao, acao: 'adicionar', item: CABO });
  const r = await post(token, { numero: joao, acao: 'gravar', cliente: {} });
  expect((r.corpo as { erro: string }).erro).toBe('Parceiro inativo ou bloqueado no Sankhya.');
  expect(s.incluirNota).toBe(0);
});

test('parceiro que não dá para conferir é recusado', async () => {
  sankhyaFalso({ parceiroErro: true });
  const { token, joao } = await cenario();
  await post(token, { numero: joao, acao: 'adicionar', item: CABO });
  const r = await post(token, { numero: joao, acao: 'gravar', cliente: {} });
  expect((r.corpo as { erro: string }).erro).toBe('Não foi possível conferir o parceiro no Sankhya. Tente de novo.');
});

test('quantidade inválida é recusada', async () => {
  sankhyaFalso();
  const { token, joao } = await cenario();
  for (const quantidade of [0, -1, 100000]) {
    const r = await post(token, { numero: joao, acao: 'adicionar', item: { ...CABO, quantidade } });
    expect((r.corpo as { erro: string }).erro).toBe('Quantidade inválida.');
  }
});

test('usuário de outra filial não usa o instalador', async () => {
  sankhyaFalso();
  const { empresaId, joao, filiais } = await cenario();
  const daLoja = await sessaoCom(empresaId, ['orcamentos.ver', 'produtos.ver'], [filiais.loja]);
  const lista = await chamarRota(handlerPainel, { metodo: 'GET', token: daLoja, query: {} });
  expect((lista.corpo as { instaladores: unknown[] }).instaladores).toEqual([]);
  expect((await post(daLoja, { numero: joao, acao: 'adicionar', item: CABO })).status).toBe(404);
});

test('remover e cancelar', async () => {
  sankhyaFalso();
  const { token, joao } = await cenario();
  await post(token, { numero: joao, acao: 'adicionar', item: CABO });
  await post(token, { numero: joao, acao: 'adicionar', item: FITA });
  const r = await post(token, { numero: joao, acao: 'remover', codProd: CABO.codProd });
  expect((r.corpo as { carrinho: { itens: { codProd: number }[] } }).carrinho.itens.map((i) => i.codProd)).toEqual([555]);
  const c = await post(token, { numero: joao, acao: 'cancelar' });
  expect((c.corpo as { carrinho: unknown }).carrinho).toBeNull();
  expect((await prisma.orcamento.findFirstOrThrow({ where: { numeroAutorizadoId: joao } })).status).toBe('CANCELADO');
});
