import type { Prisma } from '@prisma/client';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { TEXTOS_ACESSO } from '../lib/acesso/textos';
import { cifrar } from '../lib/cripto';
import { limparCacheErp } from '../lib/erp/consultar';
import { limparCacheParceiros } from '../lib/erp/parceiro';
import { esquecerSessoesSankhya } from '../lib/erp/sankhya';
import { textoOpcoesProduto, TEXTO_CHAMANDO_ATENDENTE, TEXTO_CONSULTA_INDISPONIVEL } from '../lib/fluxo/motor';
import type { Definicao } from '../lib/fluxo/tipos';
import { prisma } from '../lib/prisma';
import { chaveTelefone } from '../lib/telefone';
import { opcoesFila } from '../lib/whatsapp/fila';
import type { ProvedorWhatsApp } from '../lib/whatsapp/provedor';
import { receberMensagem } from '../lib/whatsapp/receber';
import { criarEmpresaTeste, limparBanco } from './banco';

// Passo "Consulta de produto" numa conversa de verdade: mensagem chega pelo canal, o fluxo consulta
// o ERP (API REST local de teste) e as respostas entram na fila de envio, na ordem.

opcoesFila.processarAoEnfileirar = false;

const QUARTA_10H = new Date('2026-12-09T13:00:00Z');
const TELEFONE = '5511988887777';
const provedor: ProvedorWhatsApp = { enviar: async () => ({ wamid: `wamid.out.${Math.random()}` }), baixarMidia: async () => { throw new Error('não usado neste teste'); } };

let erpUrl = '';
let pedidos: { url: string; chave: string | undefined }[] = [];
const servidor = http.createServer((req, res) => {
  pedidos.push({ url: req.url ?? '', chave: req.headers['x-api-key'] as string | undefined });
  const q = new URL(req.url ?? '/', 'http://x').searchParams.get('q') ?? '';
  const itens = q === '1001' ? [{ cod: 1001, descricao: 'CABO 2,5MM', un: 'RL', saldo: 35, psd: 189.9, pscf30: '132,93' }] : [];
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ itens }));
});

beforeAll(async () => {
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  erpUrl = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/produtos?q={busca}`;
});
afterAll(() => new Promise<void>((ok) => servidor.close(() => ok())));
afterEach(() => vi.unstubAllGlobals());
beforeEach(async () => {
  await limparBanco();
  pedidos = [];
});

const DEF: Definicao = {
  inicio: 'consulta',
  passos: [
    { id: 'consulta', nome: 'Consulta', tipo: 'consulta_produto', texto: 'Digite o código ou nome:', tabela: 'PSCF30', proximo: 'fim' },
    { id: 'fim', nome: 'Fim', tipo: 'encerrar', texto: 'Obrigado!' },
  ],
};

let seq = 0;
async function cenario(integracao: 'ligada' | 'desligada' | 'fora-do-ar' = 'ligada') {
  const { empresaId, canalId, departamentoId } = await criarEmpresaTeste();
  limparCacheErp(empresaId);
  await prisma.numeroAutorizado.create({
    data: { empresaId, telefone: TELEFONE, telefoneChave: chaveTelefone(TELEFONE), nome: 'João', ativadoEm: QUARTA_10H },
  });
  const fluxo = await prisma.fluxo.create({
    data: { empresaId, nome: 'Consulta', definicao: DEF as unknown as Prisma.InputJsonObject, versao: 2, publicadoEm: QUARTA_10H },
  });
  const canal = await prisma.canal.update({ where: { id: canalId }, data: { fluxoId: fluxo.id } });
  await prisma.integracaoErp.create({
    data: {
      empresaId,
      tipo: 'REST',
      ativo: integracao !== 'desligada',
      config: {
        rest: {
          url: integracao === 'fora-do-ar' ? 'http://127.0.0.1:1/produtos?q={busca}' : erpUrl,
          autenticacao: 'cabecalho',
          cabecalhoNome: 'x-api-key',
          caminhoLista: 'itens',
          campos: { codigo: 'cod', nome: 'descricao', unidade: 'un', estoque: 'saldo' },
          precos: { PSD: 'psd', PSCF30: 'pscf30', PSCF50: 'pscf50' },
        },
      },
      credenciais: { cabecalhoValor: cifrar('chave-do-teste') },
    },
  });
  const receber = (texto: string) =>
    receberMensagem(canal, { wamid: `wamid.in.${++seq}`, de: TELEFONE, tipo: 'texto', texto, recebidaEm: QUARTA_10H }, QUARTA_10H, provedor);
  return { empresaId, departamentoId, receber };
}

const saidasBot = async () =>
  (await prisma.mensagem.findMany({ where: { direcao: 'SAIDA', origem: 'BOT' }, orderBy: { id: 'asc' }, select: { texto: true } })).map((m) => m.texto);
const conversa = () => prisma.conversa.findFirstOrThrow({ orderBy: { id: 'desc' } });

test('encontrou: responde com o preço da tabela do passo e o disponível, mostra as opções e "3" segue o fluxo', async () => {
  const { receber } = await cenario();
  await receber('oi');
  await receber('1001');
  await receber('3');
  expect(await saidasBot()).toEqual([
    'Digite o código ou nome:',
    `Encontrei este produto:\n\n*1001 - CABO 2,5MM*\nPreço de referência (PSCF 30%): R$ 132,93 / RL\nDisponível: 35 RL\n\n${textoOpcoesProduto(false)}`,
    'Obrigado!',
  ]);
  expect((await conversa()).status).toBe('FINALIZADO');
  // a chave cifrada no banco chega decifrada ao ERP; a busca vai codificada na URL
  expect(pedidos).toEqual([{ url: '/produtos?q=1001', chave: 'chave-do-teste' }]);
});

test('não encontrou: avisa e continua no mesmo passo esperando outra busca', async () => {
  const { receber } = await cenario();
  await receber('oi');
  await receber('parafuso');
  expect((await saidasBot()).at(-1)).toMatch(/^Não encontrei produto para "parafuso"/);
  const c = await conversa();
  expect(c.status).toBe('BOT');
  expect(c.fluxoEstado).toMatchObject({ passo: 'consulta' });
  await receber('1001');
  await receber('3');
  expect((await saidasBot()).at(-1)).toBe('Obrigado!');
});

test('ERP fora do ar ou integração desligada: avisa e passa para o departamento padrão', async () => {
  for (const situacao of ['fora-do-ar', 'desligada'] as const) {
    await limparBanco();
    const { receber, departamentoId } = await cenario(situacao);
    await receber('oi');
    await receber('1001');
    expect((await saidasBot()).slice(-2)).toEqual([TEXTO_CONSULTA_INDISPONIVEL, TEXTO_CHAMANDO_ATENDENTE]);
    expect(await conversa()).toMatchObject({ status: 'FILA', departamentoId });
  }
});

test('a mesma busca dentro do tempo de cache não chama o ERP de novo', async () => {
  const { receber } = await cenario();
  await receber('oi');
  await receber('parafuso');
  await receber('parafuso');
  expect(pedidos).toHaveLength(1);
});

// ---- Parceiro inativo no Sankhya (Task 4 do Plano 5) ----

/** Sankhya falso: login OAuth, Parceiro com a situação pedida e a consulta SQL de produtos */
function sankhyaFalso(parceiro: { ativo: 'S' | 'N'; bloquear: 'S' | 'N' } | 'erro') {
  const estado = { parceiro };
  const chamadas: string[] = [];
  vi.stubGlobal('fetch', async (url: URL | string, init: RequestInit = {}) => {
    const endereco = String(url);
    chamadas.push(endereco);
    const json = (dados: unknown) => new Response(JSON.stringify(dados), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (endereco.endsWith('/authenticate')) return json({ access_token: 'AT1', expires_in: 300 });
    const corpo = JSON.parse(String(init.body ?? '{}'));
    if (corpo.serviceName === 'CRUDServiceProvider.loadRecords' && corpo.requestBody?.dataSet?.rootEntity === 'Parceiro') {
      const p = estado.parceiro;
      if (p === 'erro') return json({ status: '0', statusMessage: 'Erro interno do Sankhya' });
      return json({
        status: '1',
        responseBody: { entities: { total: '1', metadata: { fields: { field: [{ name: 'CODPARC' }, { name: 'ATIVO' }, { name: 'BLOQUEAR' }] } }, entity: { f0: { $: '77' }, f1: { $: p.ativo }, f2: { $: p.bloquear } } } },
      });
    }
    const linhas = String(corpo.requestBody?.sql).includes("'%CABO%'") ? [[1001, 'CABO 2,5MM', 'RL', 35, 132.93], [1002, 'CABO 4MM', 'RL', 10, 150]] : [[1001, 'CABO 2,5MM', 'RL', 35, 132.93]];
    return json({ status: '1', responseBody: { fieldsMetadata: [{ name: 'CODIGO' }, { name: 'NOME' }, { name: 'UNIDADE' }, { name: 'ESTOQUE' }, { name: 'PRECO_PSCF30' }], rows: linhas } });
  });
  return Object.assign(chamadas, { estado });
}

async function cenarioSankhya(codParc: number | null) {
  const { empresaId, canalId, departamentoId } = await criarEmpresaTeste();
  limparCacheErp(empresaId);
  limparCacheParceiros();
  esquecerSessoesSankhya(empresaId);
  await prisma.numeroAutorizado.create({
    data: { empresaId, telefone: TELEFONE, telefoneChave: chaveTelefone(TELEFONE), nome: 'João', ativadoEm: QUARTA_10H, codParc },
  });
  const fluxo = await prisma.fluxo.create({
    data: { empresaId, nome: 'Consulta', definicao: DEF as unknown as Prisma.InputJsonObject, versao: 2, publicadoEm: QUARTA_10H },
  });
  const canal = await prisma.canal.update({ where: { id: canalId }, data: { fluxoId: fluxo.id } });
  await prisma.integracaoErp.create({
    data: {
      empresaId,
      tipo: 'SANKHYA',
      ativo: true,
      config: { sankhya: { modo: 'oauth', leitura: 'sql' } },
      credenciais: { token: cifrar('xt'), clientId: cifrar('cid'), clientSecret: cifrar('cs') },
    },
  });
  const receber = (texto: string) =>
    receberMensagem(canal, { wamid: `wamid.in.${++seq}`, de: TELEFONE, tipo: 'texto', texto, recebidaEm: QUARTA_10H }, QUARTA_10H, provedor);
  return { departamentoId, receber };
}

test('parceiro inativo no Sankhya: só a recusa fixa, conversa vai para a fila e nenhum dado do ERP sai', async () => {
  const chamadas = sankhyaFalso({ ativo: 'N', bloquear: 'N' });
  const { receber, departamentoId } = await cenarioSankhya(77);
  await receber('oi');
  await receber('1001');

  const saidas = await saidasBot();
  expect(saidas).toEqual(['Digite o código ou nome:', TEXTOS_ACESSO.negado]);
  expect(saidas.join(' ')).not.toContain('CABO');
  expect(chamadas.some((u) => u.includes('DbExplorerSP'))).toBe(false);
  expect(await conversa()).toMatchObject({ status: 'FILA', departamentoId, operadorId: null });
  const nota = await prisma.mensagem.findFirst({ where: { origem: 'SISTEMA' }, orderBy: { id: 'desc' } });
  expect(nota?.texto).toContain('Parceiro inativo/bloqueado no Sankhya');
});

test('parceiro ativo (ou número sem codParc): a consulta funciona como antes', async () => {
  for (const codParc of [77, null]) {
    await limparBanco();
    sankhyaFalso({ ativo: 'S', bloquear: 'N' });
    const { receber } = await cenarioSankhya(codParc);
    await receber('oi');
    await receber('1001');
    await receber('3');
    expect(await saidasBot()).toEqual([
      'Digite o código ou nome:',
      `Encontrei este produto:\n\n*1001 - CABO 2,5MM*\nPreço de referência (PSCF 30%): R$ 132,93 / RL\nDisponível: 35 RL\n\n${textoOpcoesProduto(false)}`,
      'Obrigado!',
    ]);
  }
});

test('Sankhya não responde sobre o parceiro: avisa que a consulta está indisponível e chama atendente, sem dado do ERP', async () => {
  const chamadas = sankhyaFalso('erro');
  const { receber, departamentoId } = await cenarioSankhya(77);
  await receber('oi');
  await receber('1001');
  expect((await saidasBot()).slice(-2)).toEqual([TEXTO_CONSULTA_INDISPONIVEL, TEXTO_CHAMANDO_ATENDENTE]);
  expect(chamadas.some((u) => u.includes('DbExplorerSP'))).toBe(false);
  expect(await conversa()).toMatchObject({ status: 'FILA', departamentoId });
});

test('parceiro inativado depois da lista: escolher um produto da lista não mostra mais dado do ERP', async () => {
  const sankhya = sankhyaFalso({ ativo: 'S', bloquear: 'N' });
  const { receber } = await cenarioSankhya(77);
  await receber('oi');
  await receber('cabo');
  expect((await saidasBot()).at(-1)).toContain('1. 1001 - CABO 2,5MM');
  sankhya.estado.parceiro = { ativo: 'N', bloquear: 'N' };
  limparCacheParceiros();
  await receber('2');
  expect((await saidasBot()).at(-1)).toBe(TEXTOS_ACESSO.negado);
  expect((await saidasBot()).join(' ')).not.toContain('CABO 4MM*');
});

// ---- Preço pelo estado da filial do cliente ----

test('o preço segue o estado da filial do cliente; sem filial, mostra só o estoque', async () => {
  const { empresaId, receber } = await cenario();
  const atual = await prisma.integracaoErp.findUniqueOrThrow({ where: { empresaId } });
  const config = atual.config as unknown as { rest: { precos: Record<string, string> } };
  config.rest.precos = { PSCF30: 'pscf30', PSCF30_PA: 'psd' };
  const tabelas = [{ codigo: 'PSCF30', nome: '30 MT', uf: 'MT' }, { codigo: 'PSCF30_PA', nome: '30 PA', uf: 'PA', variacaoDe: 'PSCF30' }];
  await prisma.integracaoErp.update({ where: { empresaId }, data: { config: { ...config, tabelas } as unknown as Prisma.InputJsonObject } });

  await receber('oi');
  await receber('1001');
  expect((await saidasBot()).at(-1)).toContain('Preço: consulte seu vendedor');
  expect((await saidasBot()).at(-1)).not.toContain('R$');

  for (const [uf, esperado] of [['PA', '(30 PA): R$ 189,90'], ['MT', '(30 MT): R$ 132,93']]) {
    const filial = await prisma.filial.create({ data: { empresaId, nome: uf, codigo: uf, uf } });
    await prisma.numeroAutorizado.updateMany({ where: { empresaId }, data: { filialId: filial.id } });
    await receber('1');
    await receber('1001');
    expect((await saidasBot()).at(-1)).toContain(esperado);
  }
});
