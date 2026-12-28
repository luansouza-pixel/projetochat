import type { Prisma } from '@prisma/client';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cifrar } from '../lib/cripto';
import { limparCacheErp } from '../lib/erp/consultar';
import { limparCacheParceiros } from '../lib/erp/parceiro';
import { esquecerSessoesSankhya } from '../lib/erp/sankhya';
import { textoOpcoesProduto } from '../lib/fluxo/motor';
import type { Definicao } from '../lib/fluxo/tipos';
import { abrirCarrinho, adicionarItem } from '../lib/orcamento/carrinho';
import { conduzirOrcamento, TEXTOS_ORCAMENTO } from '../lib/orcamento/conversa';
import { prisma } from '../lib/prisma';
import { chaveTelefone } from '../lib/telefone';
import { opcoesFila } from '../lib/whatsapp/fila';
import type { ProvedorWhatsApp } from '../lib/whatsapp/provedor';
import { receberMensagem } from '../lib/whatsapp/receber';
import { criarEmpresaTeste, limparBanco } from './banco';

// Orçamento pelo WhatsApp de ponta a ponta: mensagem chega pelo canal, o fluxo conduz o carrinho,
// grava no Sankhya (falso, por fetch simulado) e o PDF entra na fila como documento.

opcoesFila.processarAoEnfileirar = false;

const AGORA = new Date('2026-12-16T13:00:00Z');
const TELEFONE = '5511988887777';
const provedor: ProvedorWhatsApp = { enviar: async () => ({ wamid: `wamid.out.${Math.random()}` }), baixarMidia: async () => { throw new Error('não usado'); } };

const DEF: Definicao = {
  inicio: 'menu',
  passos: [
    {
      id: 'menu',
      nome: 'Menu',
      tipo: 'menu',
      texto: 'Como posso ajudar?',
      opcoes: [
        { id: 'o1', rotulo: 'Fazer orçamento', proximo: 'orc' },
        { id: 'o2', rotulo: 'Meus orçamentos', proximo: 'meus' },
        { id: 'o3', rotulo: 'Consultar produto', proximo: 'consulta' },
      ],
    },
    { id: 'orc', nome: 'Orçamento', tipo: 'orcamento', tabela: 'PSD', proximo: 'fim' },
    { id: 'meus', nome: 'Meus orçamentos', tipo: 'meus_orcamentos', proximo: 'fim' },
    { id: 'consulta', nome: 'Consulta', tipo: 'consulta_produto', texto: 'Digite o código ou nome:', tabela: 'PSD', proximo: 'fim', orcamento: 'orc' },
    { id: 'fim', nome: 'Fim', tipo: 'encerrar', texto: 'Obrigado!' },
  ],
};

const PRODUTOS: Record<string, unknown[][]> = {
  CABO: [
    [10234, 'CABO 2,5MM', 'RL', 35, 189.9],
    [10235, 'CABO 4MM', 'RL', 0, 250],
  ],
  '10234': [[10234, 'CABO 2,5MM', 'RL', 35, 189.9]],
  FITA: [[555, 'FITA ISOLANTE', 'UN', 100, 9.9]],
};

type Sankhya = { incluirNota: number; falharInclusao: boolean; parceiroErro: boolean; durante?: 'busca' | 'gravacao' };
let sankhya: Sankhya;

function sankhyaFalso() {
  sankhya = { incluirNota: 0, falharInclusao: false, parceiroErro: false };
  vi.stubGlobal('fetch', async (url: URL | string, init: RequestInit = {}) => {
    const json = (dados: unknown) => new Response(JSON.stringify(dados), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const registros = (campos: string[], linhas: unknown[][]) =>
      json({
        status: '1',
        responseBody: { entities: { total: String(linhas.length), metadata: { fields: { field: campos.map((name) => ({ name })) } }, entity: linhas.map((l) => Object.fromEntries(l.map((v, i) => [`f${i}`, { $: String(v) }]))) } },
      });
    if (String(url).endsWith('/authenticate')) return json({ access_token: 'AT1', expires_in: 300 });
    const corpo = JSON.parse(String(init.body ?? '{}'));
    if (corpo.serviceName === 'DbExplorerSP.executeQuery') {
      if (sankhya.durante === 'busca') await prisma.conversa.updateMany({ data: { status: 'ATIVO' } });
      const sql = String(corpo.requestBody.sql);
      const chave = Object.keys(PRODUTOS).find((k) => sql.includes(`'%${k}%'`));
      return json({ status: '1', responseBody: { fieldsMetadata: ['CODIGO', 'NOME', 'UNIDADE', 'ESTOQUE', 'PRECO_PSD'].map((name) => ({ name })), rows: chave ? PRODUTOS[chave] : [] } });
    }
    if (corpo.serviceName === 'CACSP.incluirNota') {
      sankhya.incluirNota++;
      if (sankhya.durante === 'gravacao') await prisma.conversa.updateMany({ data: { status: 'ATIVO' } });
      if (sankhya.falharInclusao) return json({ status: '0', statusMessage: 'Parceiro sem tabela de preço' });
      return json({ status: '1', responseBody: { pk: { NUNOTA: { $: String(5000 + sankhya.incluirNota) } } } });
    }
    const dataSet = corpo.requestBody?.dataSet;
    switch (dataSet?.rootEntity) {
      case 'Parceiro':
        if (sankhya.parceiroErro) return json({ status: '0', statusMessage: 'Erro interno do Sankhya' });
        return registros(['CODPARC', 'ATIVO', 'BLOQUEAR'], [[77, 'S', 'N']]);
      case 'CabecalhoNota':
        return registros(['NUNOTA', 'VLRNOTA'], [[dataSet.criteria.parameter[0].$, '1234.5']]);
      case 'ItemNota':
        return registros(['NUNOTA', 'SEQUENCIA', 'CODPROD', 'VLRUNIT', 'VLRTOT'], [[dataSet.criteria.parameter[0].$, 1, 10234, '123.45', '1234.5']]);
    }
    return json({ status: '0', statusMessage: `inesperado: ${corpo.serviceName}` });
  });
}

beforeEach(async () => {
  await limparBanco();
  limparCacheParceiros();
  process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'orcamento-conversa-'));
  sankhyaFalso();
});
afterEach(() => vi.unstubAllGlobals());

let seq = 0;
async function cenario(opcoes: { codParc?: number | null; testador?: boolean; modoTeste?: boolean } = {}) {
  const { empresaId, canalId, departamentoId } = await criarEmpresaTeste();
  limparCacheErp(empresaId);
  esquecerSessoesSankhya(empresaId);
  const vendedor = await prisma.usuario.create({ data: { empresaId, nome: 'Carla Vendedora', email: `v-${Math.random()}@t.local`, senhaHash: 'x', codVendSankhya: 55 } });
  const numero = await prisma.numeroAutorizado.create({
    data: {
      empresaId,
      telefone: TELEFONE,
      telefoneChave: chaveTelefone(TELEFONE),
      nome: 'João Instalador',
      ativadoEm: AGORA,
      codParc: opcoes.codParc === undefined ? 77 : opcoes.codParc,
      testador: opcoes.testador ?? true,
      vendedorId: vendedor.id,
    },
  });
  const fluxo = await prisma.fluxo.create({ data: { empresaId, nome: 'Orçamento', definicao: DEF as unknown as Prisma.InputJsonObject, versao: 1, publicadoEm: AGORA } });
  const canal = await prisma.canal.update({ where: { id: canalId }, data: { fluxoId: fluxo.id } });
  await prisma.integracaoErp.create({
    data: {
      empresaId,
      tipo: 'SANKHYA',
      ativo: true,
      config: { sankhya: { modo: 'oauth', leitura: 'sql', orcamento: { topTeste: 999, topOrcamento: 900, modoTeste: opcoes.modoTeste ?? true, empresaPadrao: 1, validadeDias: 7 } } },
      credenciais: { token: cifrar('xt'), clientId: cifrar('cid'), clientSecret: cifrar('cs') },
    },
  });
  const receber = (texto: string) =>
    receberMensagem(canal, { wamid: `wamid.in.${++seq}`, de: TELEFONE, tipo: 'texto', texto, recebidaEm: AGORA }, AGORA, provedor);
  return { empresaId, numeroId: numero.id, vendedorId: vendedor.id, departamentoId, receber };
}

const saidas = async () =>
  (await prisma.mensagem.findMany({ where: { direcao: 'SAIDA', origem: 'BOT' }, orderBy: { id: 'asc' }, select: { texto: true, tipo: true, arquivoId: true } }));
const textos = async () => (await saidas()).map((m) => m.texto);
const ultimaConversa = () => prisma.conversa.findFirstOrThrow({ orderBy: { id: 'desc' } });
const notaInterna = async () => (await prisma.mensagem.findFirst({ where: { origem: 'SISTEMA' }, orderBy: { id: 'desc' } }))?.texto ?? '';

/** Do menu até o resumo: busca "cabo", escolhe o 1º, 10 unidades, finaliza, cliente Maria, pula o telefone */
async function ateOResumo(receber: (t: string) => Promise<unknown>) {
  for (const t of ['oi', '1', 'cabo', '1', '10', '2', 'Maria Cliente', 'pular']) await receber(t);
}

test('caminho feliz: monta o carrinho, grava no Sankhya e envia o PDF como documento', async () => {
  const { receber } = await cenario();
  await ateOResumo(receber);
  const t = await textos();
  expect(t).toContain(TEXTOS_ORCAMENTO.pedirProduto);
  expect(t).toContain('Encontrei 2 produtos:\n\n1. 10234 - CABO 2,5MM\n2. 10235 - CABO 4MM\n\nResponda com o número ou faça outra busca.');
  expect(t.find((x) => x?.startsWith('Adicionado: 10 RL de CABO 2,5MM.'))).toBeTruthy();
  expect(t.at(-1)).toContain('Os preços são calculados pela sua tabela no Sankhya ao confirmar.');
  expect(t.at(-1)).toContain('10 RL - CABO 2,5MM');
  expect(t.at(-1)).toContain('Maria Cliente');

  await receber('1');

  const orcamento = await prisma.orcamento.findFirstOrThrow();
  expect(orcamento).toMatchObject({ status: 'ENVIADO', nunota: 5001, teste: true, clienteNome: 'Maria Cliente', clienteTelefone: null });
  expect(orcamento.arquivoId).not.toBeNull();
  const fim = (await saidas()).slice(-3);
  expect(fim[0].texto).toBe('Orçamento nº 5001 gravado no Sankhya.\nTotal: R$ 1.234,50');
  expect(fim[1]).toEqual({ tipo: 'documento', arquivoId: orcamento.arquivoId, texto: 'Orçamento nº 5001 válido até 23/12. Encaminhe ao seu cliente.' });
  expect(fim[2].texto).toBe('Obrigado!');
  expect((await ultimaConversa()).status).toBe('FINALIZADO');
  expect(sankhya.incluirNota).toBe(1);
});

test('atendente assume durante a busca no orçamento: o bot não fala por cima', async () => {
  const { receber } = await cenario();
  for (const t of ['oi', '1']) await receber(t);
  const antes = await textos();
  sankhya.durante = 'busca';
  await receber('cabo');
  expect(await textos()).toEqual(antes);
});

test('atendente assume durante a gravação: o orçamento gravado e o PDF chegam, sem o resto do fluxo', async () => {
  const { receber } = await cenario();
  await ateOResumo(receber);
  const antes = (await saidas()).length;
  sankhya.durante = 'gravacao';
  await receber('1');
  const novas = (await saidas()).slice(antes);
  expect(novas).toHaveLength(2);
  expect(novas[0].texto).toContain('Orçamento nº 5001 gravado');
  expect(novas[1].tipo).toBe('documento');
  expect((await ultimaConversa()).status).toBe('ATIVO');
});

test('atendente assume e a gravação falha: a nota interna avisa que pode ter sido gravado', async () => {
  const { receber } = await cenario();
  await ateOResumo(receber);
  sankhya.durante = 'gravacao';
  sankhya.falharInclusao = true;
  await receber('1');
  expect(await notaInterna()).toContain('Pode ter sido gravado');
  expect((await ultimaConversa()).status).toBe('ATIVO');
});

test('quantidade inválida repete a pergunta; acima do estoque avisa sem bloquear', async () => {
  const { receber } = await cenario();
  for (const t of ['oi', '1', '10234', 'abc']) await receber(t);
  expect((await textos()).at(-1)).toBe(TEXTOS_ORCAMENTO.quantidadeInvalida);
  await receber('50');
  expect((await textos()).at(-1)).toContain('Atenção: acima do estoque disponível (35 RL).');
  expect((await prisma.orcamentoItem.findFirstOrThrow()).quantidade.toNumber()).toBe(50);
});

test('"1" (Confirmar) mandado duas vezes seguidas grava uma nota só', async () => {
  const { receber } = await cenario();
  await ateOResumo(receber);
  await receber('1');
  await receber('1');
  expect(sankhya.incluirNota).toBe(1);
});

test('número sem parceiro do Sankhya: explica e chama o vendedor', async () => {
  const { receber, vendedorId } = await cenario({ codParc: null });
  await receber('oi');
  await receber('1');
  expect((await textos()).at(-1)).toBe(TEXTOS_ORCAMENTO.semParceiro);
  expect(await ultimaConversa()).toMatchObject({ status: 'FILA', operadorId: vendedorId });
});

test('modo de teste e número que não é testador: não libera e chama o vendedor', async () => {
  const { receber, vendedorId } = await cenario({ testador: false });
  await receber('oi');
  await receber('1');
  expect((await textos()).at(-1)).toBe(TEXTOS_ORCAMENTO.naoLiberado);
  expect(await ultimaConversa()).toMatchObject({ status: 'FILA', operadorId: vendedorId });
  expect(await prisma.orcamento.count()).toBe(0);
});

test('erro do Sankhya ao confirmar: orçamento em ERRO e conversa com o vendedor, com nota interna', async () => {
  const { receber, vendedorId } = await cenario();
  await ateOResumo(receber);
  sankhya.falharInclusao = true;
  await receber('1');
  const o = await prisma.orcamento.findFirstOrThrow();
  expect(o.status).toBe('ERRO');
  expect((await textos()).at(-1)).toBe(TEXTOS_ORCAMENTO.erroGravar);
  expect(await ultimaConversa()).toMatchObject({ status: 'FILA', operadorId: vendedorId });
  expect(await notaInterna()).toBe(`Orçamento #${o.id} com erro: ${o.erro}. Pode ter sido gravado: procure "FutureChat #${o.id}" no Sankhya antes de refazer.`);
});

test('carrinho em aberto é retomado em outra conversa', async () => {
  const { receber } = await cenario();
  for (const t of ['oi', '1', '10234', '3']) await receber(t);
  await prisma.conversa.updateMany({ data: { status: 'FINALIZADO', finalizadaEm: AGORA } });

  await receber('oi');
  await receber('1');
  expect((await textos()).at(-1)).toBe('Você tem um orçamento em aberto com 1 item.\n1. Continuar\n2. Começar outro');
  await receber('1');
  await receber('3'); // Ver itens
  expect((await textos()).at(-1)).toContain('3 RL - CABO 2,5MM');
  expect(await prisma.orcamento.count()).toBe(1);
});

test('"Adicionar ao orçamento" a partir da consulta pergunta a quantidade do produto escolhido', async () => {
  const { receber } = await cenario();
  for (const t of ['oi', '3', '10234']) await receber(t);
  expect((await textos()).at(-1)).toContain(textoOpcoesProduto(true));
  await receber('1');
  expect((await textos()).at(-1)).toContain('Quantos RL de *CABO 2,5MM*?');
  await receber('4');
  expect((await prisma.orcamentoItem.findFirstOrThrow()).codProd).toBe(10234);
});

test('Meus orçamentos: lista os enviados e "Reenviar PDF" manda o mesmo arquivo', async () => {
  const { receber } = await cenario();
  await ateOResumo(receber);
  await receber('1');
  const { arquivoId } = await prisma.orcamento.findFirstOrThrow();

  for (const t of ['oi', '2']) await receber(t);
  expect((await textos()).at(-1)).toContain('1. Nº 5001');
  await receber('1');
  expect((await textos()).at(-1)).toBe('Orçamento nº 5001:\n1. Reenviar PDF\n2. Quero fechar pedido\n3. Menu');
  await receber('1');
  const documentos = (await saidas()).filter((m) => m.tipo === 'documento');
  expect(documentos).toHaveLength(2);
  expect(documentos[1].arquivoId).toBe(arquivoId);
});

test('Meus orçamentos: "Quero fechar pedido" chama o vendedor com o número do orçamento na nota', async () => {
  const { receber, vendedorId } = await cenario();
  await ateOResumo(receber);
  await receber('1');
  for (const t of ['oi', '2', '1', '2']) await receber(t);
  expect(await ultimaConversa()).toMatchObject({ status: 'FILA', operadorId: vendedorId });
  expect(await notaInterna()).toBe('Instalador quer fechar o orçamento nº 5001');
});

test('simulação nunca grava no Sankhya nem no banco', async () => {
  const { empresaId } = await cenario();
  const passo = DEF.passos.find((p) => p.id === 'orc')!;
  const autorizado = { id: 0, nome: 'Instalador Teste', codParc: 1, testador: true, filialId: null, vendedorId: null, uf: null };
  const base = { conversaId: 0, empresaId, autorizado, passo: passo as never, variaveis: {}, agora: AGORA, simulacao: true };
  let r = await conduzirOrcamento(base);
  for (const texto of ['cabo', '1', '10', '2', 'Maria', 'pular', '1']) r = await conduzirOrcamento({ ...base, texto, subestado: r.subestado });
  expect(r.saidas).toEqual([TEXTOS_ORCAMENTO.simulacao]);
  expect(r.fim).toBe('proximo');
  expect(sankhya.incluirNota).toBe(0);
  expect(await prisma.orcamento.count()).toBe(0);
});

test('orçamento que não foi gravado é oferecido de novo e "Tentar gravar de novo" grava', async () => {
  const { receber } = await cenario();
  await ateOResumo(receber);
  sankhya.falharInclusao = true;
  await receber('1');
  expect((await prisma.orcamento.findFirstOrThrow()).status).toBe('ERRO');
  await prisma.conversa.updateMany({ data: { status: 'FINALIZADO', finalizadaEm: AGORA } });
  sankhya.falharInclusao = false;

  await receber('oi');
  await receber('1');
  expect((await textos()).at(-1)).toBe('Seu último orçamento (1 item) não foi gravado no Sankhya.\n1. Tentar gravar de novo\n2. Começar outro');
  await receber('1');
  expect(await prisma.orcamento.findFirstOrThrow()).toMatchObject({ status: 'ENVIADO', nunota: 5002 });
  expect(await prisma.orcamento.count()).toBe(1);
});

test('Sankhya não confirma o parceiro: o orçamento não começa e a conversa vai para a equipe', async () => {
  const { receber, departamentoId } = await cenario();
  sankhya.parceiroErro = true;
  await receber('oi');
  await receber('1');
  expect((await textos()).at(-1)).toBe(TEXTOS_ORCAMENTO.parceiroIndisponivel);
  expect(await ultimaConversa()).toMatchObject({ status: 'FILA', departamentoId, operadorId: null });
  expect(await prisma.orcamento.count()).toBe(0);
});

test('simulação com subestado adulterado não mexe em orçamento de nenhuma empresa', async () => {
  const { empresaId, numeroId } = await cenario();
  const { empresaId: outra } = await criarEmpresaTeste();
  const alvo = await prisma.orcamento.create({ data: { empresaId: outra, status: 'RASCUNHO' } });
  const passo = DEF.passos.find((p) => p.id === 'orc')!;
  const autorizado = { id: numeroId, nome: 'Instalador Teste', codParc: 1, testador: true, filialId: null, vendedorId: null, uf: null };
  const base = { conversaId: 0, empresaId, autorizado, passo: passo as never, variaveis: {}, agora: AGORA, simulacao: true };
  for (const subestado of [{ etapa: 'retomar', orcamentoId: alvo.id }, { etapa: 'quantidade', orcamentoId: alvo.id, produto: { codigo: '1', nome: 'X', unidade: null, estoque: null, detalhe: '' } }, { etapa: 'mais' }]) {
    for (const texto of ['2', '4', '10']) await conduzirOrcamento({ ...base, texto, subestado });
  }
  expect(await prisma.orcamento.findUniqueOrThrow({ where: { id: alvo.id } })).toMatchObject({ status: 'RASCUNHO' });
  expect(await prisma.orcamentoItem.count()).toBe(0);
});

test('carrinho montado pelo painel não é retomado nem cancelado pelo WhatsApp', async () => {
  const { empresaId, numeroId, receber } = await cenario();
  const doPainel = await abrirCarrinho({ empresaId, numeroAutorizadoId: numeroId, conversaId: null, codParc: 77 });
  await adicionarItem(doPainel.id, { codProd: 555, descricao: 'FITA', unidade: 'UN', quantidade: 2 });
  const comErro = await abrirCarrinho({ empresaId, numeroAutorizadoId: numeroId, conversaId: null, codParc: 77 });
  await prisma.orcamento.update({ where: { id: comErro.id }, data: { status: 'ERRO' } });

  await receber('oi');
  await receber('1');
  // Nem "orçamento em aberto" nem "não foi gravado": começa um carrinho novo do WhatsApp
  expect((await textos()).at(-1)).not.toMatch(/em aberto|não foi gravado/);
  const doZap = await prisma.orcamento.findFirstOrThrow({ where: { numeroAutorizadoId: numeroId, conversaId: { not: null } } });
  expect(doZap.id).not.toBe(doPainel.id);
  expect((await prisma.orcamento.findUniqueOrThrow({ where: { id: doPainel.id } })).status).toBe('RASCUNHO');
  expect(await prisma.orcamentoItem.count({ where: { orcamentoId: doPainel.id } })).toBe(1);
});

test('orçamento mostra o preço de referência do estado da filial; sem filial, manda consultar o vendedor', async () => {
  const { empresaId } = await criarEmpresaTeste();
  limparCacheErp(empresaId);
  esquecerSessoesSankhya(empresaId);
  await prisma.integracaoErp.create({
    data: {
      empresaId,
      tipo: 'SANKHYA',
      ativo: true,
      config: { tabelas: [{ codigo: 'PSD', nome: 'PSD MT', uf: 'MT' }, { codigo: 'PSD_PA', nome: 'PSD PA', uf: 'PA', variacaoDe: 'PSD' }], sankhya: { modo: 'oauth' } },
      credenciais: { token: cifrar('xtoken'), clientId: cifrar('cid'), clientSecret: cifrar('seg') },
    },
  });
  const buscar = async (uf: string | null) => {
    const base = { conversaId: 0, empresaId, autorizado: { id: 0, nome: 'T', codParc: null, testador: true, filialId: null, vendedorId: null, uf }, passo: DEF.passos[1] as never, variaveis: {}, agora: AGORA, simulacao: true };
    const entrou = await conduzirOrcamento(base);
    return String((await conduzirOrcamento({ ...base, texto: '10234', subestado: entrou.subestado })).saidas[0]);
  };
  expect(await buscar('MT')).toContain('(PSD MT): R$ 189,90');
  expect(await buscar('PA')).toContain('(PSD PA): sem preço nesta tabela');
  expect(await buscar(null)).toContain('Preço: consulte seu vendedor');
});
