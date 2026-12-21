import type { Prisma } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cifrar } from '../lib/cripto';
import { limparCacheParceiros, situacaoParceiro } from '../lib/erp/parceiro';
import { esquecerSessoesSankhya } from '../lib/erp/sankhya';
import { abrirCarrinho, adicionarItem } from '../lib/orcamento/carrinho';
import { confirmarOrcamento } from '../lib/orcamento/confirmar';
import { prisma } from '../lib/prisma';
import { autorizarNumero, criarEmpresaTeste, limparBanco } from './banco';
import { sankhyaFalso } from './sankhya-falso';

// Confirmação do orçamento contra um Sankhya falso (fetch simulado, com estado): grava a nota uma vez só,
// lê os totais calculados pelo Sankhya e, depois de uma falha no meio, acha a nota pela marca em vez de duplicar.

const AGORA = new Date('2026-12-16T13:00:00Z');

beforeEach(async () => {
  await limparBanco();
  limparCacheParceiros();
});
afterEach(() => vi.unstubAllGlobals());

async function cenario(orcamento: Record<string, unknown> = { topTeste: 999, topOrcamento: 900, modoTeste: true, empresaPadrao: 1, validadeDias: 7, tipoNegociacao: 12 }) {
  const { empresaId } = await criarEmpresaTeste();
  esquecerSessoesSankhya(empresaId);
  await prisma.integracaoErp.create({
    data: {
      empresaId,
      tipo: 'SANKHYA',
      ativo: true,
      config: { sankhya: { modo: 'oauth', orcamento } } as Prisma.InputJsonObject,
      credenciais: { token: cifrar('xt'), clientId: cifrar('cid'), clientSecret: cifrar('cs') },
    },
  });
  const vendedor = await prisma.usuario.create({ data: { empresaId, nome: 'Vendedor', email: `v-${Math.random()}@t.local`, senhaHash: 'x', codVendSankhya: 55 } });
  const numero = await autorizarNumero(empresaId, '5511988887777');
  await prisma.numeroAutorizado.update({ where: { id: numero.id }, data: { codParc: 77, vendedorId: vendedor.id } });
  const carrinho = await abrirCarrinho({ empresaId, numeroAutorizadoId: numero.id, conversaId: null, codParc: 77 });
  await adicionarItem(carrinho.id, { codProd: 10234, descricao: 'CABO 2,5MM', unidade: 'RL', quantidade: 10 });
  await adicionarItem(carrinho.id, { codProd: 555, descricao: 'FITA', unidade: 'UN', quantidade: 2.5 });
  await prisma.orcamento.update({ where: { id: carrinho.id }, data: { clienteNome: 'Maria Cliente' } });
  return { empresaId, orcamentoId: carrinho.id };
}

describe('confirmarOrcamento', () => {
  test('grava no Sankhya (TOP de teste), guarda o NUNOTA, os totais e os preços que o Sankhya calculou', async () => {
    const s = sankhyaFalso();
    const { orcamentoId } = await cenario();

    const o = await confirmarOrcamento(orcamentoId, AGORA);

    expect(o).toMatchObject({ status: 'ENVIADO', nunota: 5001, teste: true, codEmp: 1, erro: null });
    expect(Number(o.totalNota)).toBe(1234.5);
    expect(Number(o.totalProdutos)).toBe(1234.5);
    expect(o.validoAte?.toISOString()).toBe('2026-12-23T13:00:00.000Z');
    expect(o.enviadoEm?.toISOString()).toBe(AGORA.toISOString());
    const itens = await prisma.orcamentoItem.findMany({ where: { orcamentoId }, orderBy: { ordem: 'asc' } });
    expect(itens.map((i) => [i.codProd, Number(i.precoUnitario), Number(i.total)])).toEqual([
      [10234, 100.45, 1004.5],
      [555, 92, 230],
    ]);
    const cab = (s.notas[0].corpo as { nota: { cabecalho: Record<string, { $?: string }> } }).nota.cabecalho;
    expect(cab.CODTIPOPER.$).toBe('999');
    expect(cab.CODVEND.$).toBe('55');
    expect(cab.OBSERVACAO.$).toContain(`FutureChat #${orcamentoId}`);
  });

  test('fora do modo de teste usa a TOP de orçamento', async () => {
    const s = sankhyaFalso();
    const { orcamentoId } = await cenario({ topTeste: 999, topOrcamento: 900, modoTeste: false, empresaPadrao: 1 });
    const o = await confirmarOrcamento(orcamentoId, AGORA);
    expect(o.teste).toBe(false);
    expect((s.notas[0].corpo as { nota: { cabecalho: Record<string, { $?: string }> } }).nota.cabecalho.CODTIPOPER.$).toBe('900');
  });

  test('dois "Confirmar" ao mesmo tempo gravam uma nota só', async () => {
    const s = sankhyaFalso();
    const { orcamentoId } = await cenario();
    const [a, b] = await Promise.all([confirmarOrcamento(orcamentoId, AGORA), confirmarOrcamento(orcamentoId, AGORA)]);
    expect(s.incluirNota).toBe(1);
    // a segunda resposta pode chegar com a primeira ainda gravando (ENVIANDO) ou já gravada (ENVIADO)
    for (const o of [a, b]) expect(['ENVIADO', 'ENVIANDO']).toContain(o.status);
    expect((await prisma.orcamento.findUniqueOrThrow({ where: { id: orcamentoId } })).nunota).toBe(5001);
  });

  test('falha de rede depois de gravar: na mesma tentativa acha a nota pela marca (do mesmo parceiro e TOP), sem gravar de novo', async () => {
    const s = sankhyaFalso({ falharAposGravar: 1 });
    const { orcamentoId } = await cenario();

    const o = await confirmarOrcamento(orcamentoId, AGORA);

    expect(s.incluirNota).toBe(1);
    expect(o).toMatchObject({ status: 'ENVIADO', nunota: 5001, erro: null });
    expect(s.buscasPorMarca[0]).toEqual([`%FutureChat #${orcamentoId}%`, expect.any(String), '77', '999']);
  });

  test('falha de rede antes de gravar: fica em ERRO e a nova tentativa grava (uma nota só)', async () => {
    const s = sankhyaFalso({ falharSemGravar: 1 });
    const { orcamentoId } = await cenario();
    await expect(confirmarOrcamento(orcamentoId, AGORA)).rejects.toThrow('não respondeu');
    expect(await prisma.orcamento.findUniqueOrThrow({ where: { id: orcamentoId } })).toMatchObject({ status: 'ERRO', nunota: null });

    const o = await confirmarOrcamento(orcamentoId, AGORA);
    expect(o).toMatchObject({ status: 'ENVIADO', nunota: 5002 });
    expect(s.notas).toHaveLength(1);
  });

  test('leitura dos totais falha depois de gravar: o NUNOTA fica guardado e a nova tentativa não grava de novo', async () => {
    const s = sankhyaFalso({ falharTotais: 1 });
    const { orcamentoId } = await cenario();
    await expect(confirmarOrcamento(orcamentoId, AGORA)).rejects.toThrow('Falha ao ler a nota');
    expect(await prisma.orcamento.findUniqueOrThrow({ where: { id: orcamentoId } })).toMatchObject({ status: 'ERRO', nunota: 5001 });

    const o = await confirmarOrcamento(orcamentoId, AGORA);
    expect(o).toMatchObject({ status: 'ENVIADO', nunota: 5001 });
    expect(s.incluirNota).toBe(1);
  });

  test('orçamento parado em ENVIANDO há mais de 5 minutos (painel caiu no meio) é retomado; recente não', async () => {
    const s = sankhyaFalso();
    const { orcamentoId } = await cenario();
    await prisma.orcamento.update({ where: { id: orcamentoId }, data: { status: 'ENVIANDO' } });

    expect((await confirmarOrcamento(orcamentoId, new Date(Date.now() + 60 * 1000))).status).toBe('ENVIANDO');
    expect(s.incluirNota).toBe(0);

    const o = await confirmarOrcamento(orcamentoId, new Date(Date.now() + 6 * 60 * 1000));
    expect(o).toMatchObject({ status: 'ENVIADO', nunota: 5001 });
    expect(s.buscasPorMarca).toHaveLength(1); // procurou antes de gravar
  });

  test('parceiro inativado com o cache ainda dizendo "ativo": o Confirmar consulta de novo e bloqueia', async () => {
    const s = sankhyaFalso();
    const { empresaId, orcamentoId } = await cenario();
    expect(await situacaoParceiro(empresaId, 77)).toBe('ativo');
    s.opcoes.parceiroAtivo = false;
    await expect(confirmarOrcamento(orcamentoId, AGORA)).rejects.toThrow('Parceiro inativo ou bloqueado no Sankhya.');
    expect(s.incluirNota).toBe(0);
  });

  test('Sankhya não responde sobre o parceiro: o Confirmar não grava', async () => {
    const s = sankhyaFalso({ parceiroErro: true });
    const { orcamentoId } = await cenario();
    await expect(confirmarOrcamento(orcamentoId, AGORA)).rejects.toThrow('Não foi possível conferir o parceiro no Sankhya.');
    expect(s.incluirNota).toBe(0);
  });

  test('parceiro inativo na hora de confirmar: ERRO e nada é gravado no Sankhya', async () => {
    const s = sankhyaFalso({ parceiroAtivo: false });
    const { orcamentoId } = await cenario();
    await expect(confirmarOrcamento(orcamentoId, AGORA)).rejects.toThrow('Parceiro inativo ou bloqueado no Sankhya.');
    expect(s.incluirNota).toBe(0);
    expect(await prisma.orcamento.findUniqueOrThrow({ where: { id: orcamentoId } })).toMatchObject({ status: 'ERRO', erro: 'Parceiro inativo ou bloqueado no Sankhya.' });
  });

  test('sem TOP configurada para o modo: ERRO explicando o que preencher', async () => {
    const s = sankhyaFalso();
    const { orcamentoId } = await cenario({ topTeste: 999, modoTeste: false, empresaPadrao: 1 });
    await expect(confirmarOrcamento(orcamentoId, AGORA)).rejects.toThrow('Configure a TOP de orçamento em Integração ERP.');
    expect(s.incluirNota).toBe(0);
  });

  test('orçamento já enviado não é gravado de novo', async () => {
    const s = sankhyaFalso();
    const { orcamentoId } = await cenario();
    await confirmarOrcamento(orcamentoId, AGORA);
    const de_novo = await confirmarOrcamento(orcamentoId, AGORA);
    expect(de_novo.status).toBe('ENVIADO');
    expect(s.incluirNota).toBe(1);
  });
});
