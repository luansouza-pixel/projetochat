import type { Prisma } from '@prisma/client';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { TEXTOS_ACESSO } from '../lib/acesso/textos';
import { permitirMensagem } from '../lib/assistente/limite';
import { cifrar } from '../lib/cripto';
import { limparCacheErp } from '../lib/erp/consultar';
import { limparCacheParceiros } from '../lib/erp/parceiro';
import { esquecerSessoesSankhya } from '../lib/erp/sankhya';
import { TEXTO_MUITAS_MENSAGENS } from '../lib/fluxo/executar';
import { TEXTO_ASSISTENTE_NAO_ENTENDI, TEXTO_CHAMANDO_ATENDENTE } from '../lib/fluxo/motor';
import type { Definicao } from '../lib/fluxo/tipos';
import { prisma } from '../lib/prisma';
import { chaveTelefone } from '../lib/telefone';
import { opcoesFila } from '../lib/whatsapp/fila';
import type { ProvedorWhatsApp } from '../lib/whatsapp/provedor';
import { receberMensagem } from '../lib/whatsapp/receber';
import { criarEmpresaTeste, limparBanco } from './banco';

// Assistente de IA numa conversa de verdade: Gemini simulado, ERP REST local de teste.

opcoesFila.processarAoEnfileirar = false;

const TELEFONE = '5511988887777';
const NOME = 'Fulano Instalador';
const provedor: ProvedorWhatsApp = { enviar: async () => ({ wamid: `wamid.out.${Math.random()}` }), baixarMidia: async () => { throw new Error('não usado neste teste'); } };

let erpUrl = '';
let buscas: string[] = [];
const servidor = http.createServer((req, res) => {
  const q = new URL(req.url ?? '/', 'http://x').searchParams.get('q') ?? '';
  buscas.push(q);
  const itens = q.includes('cabo') ? [{ cod: 1001, descricao: 'CABO 2,5MM', un: 'RL', saldo: 35, mt: 132.93, pa: 189.9 }] : [];
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ itens }));
});
beforeAll(async () => {
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  erpUrl = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/produtos?q={busca}`;
});
afterAll(() => new Promise<void>((ok) => servidor.close(() => ok())));

/** Horário próprio por teste: o limite por minuto fica na memória do processo */
let agora = new Date('2026-12-28T13:00:00Z');
beforeEach(async () => {
  await limparBanco();
  buscas = [];
  agora = new Date(agora.getTime() + 3600_000);
  vi.stubEnv('GEMINI_API_KEY', 'chave-de-teste');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Troca só as chamadas ao Gemini (e ao Sankhya, quando pedido); o ERP REST local é de verdade */
function geminiFalso(responder: (falas: string[]) => Promise<object | number> | object | number, sankhya?: (corpo: Record<string, unknown>, url: string) => unknown) {
  const corpos: string[] = [];
  const original = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: URL | string, init: RequestInit = {}) => {
    if (String(url).includes('generativelanguage.googleapis.com')) {
      corpos.push(String(init.body));
      const falas = JSON.parse(String(init.body)).contents.map((c: { parts: { text: string }[] }) => c.parts[0].text);
      const r = await responder(falas);
      if (typeof r === 'number') return new Response('{}', { status: r });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(r) }] } }] }), { status: 200 });
    }
    if (sankhya) return new Response(JSON.stringify(sankhya(JSON.parse(String(init.body || '{}').startsWith('{') ? String(init.body || '{}') : '{}'), String(url))), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return original(url, init);
  });
  return corpos;
}

const DEF: Definicao = {
  inicio: 'ia',
  passos: [
    { id: 'ia', nome: 'Assistente', tipo: 'assistente', texto: 'O que procura?', tabela: 'T', proximo: 'fim', desligado: 'consulta' },
    { id: 'consulta', nome: 'Consulta', tipo: 'consulta_produto', texto: 'Digite o código:', tabela: 'T', proximo: 'fim' },
    { id: 'fim', nome: 'Fim', tipo: 'encerrar', texto: 'Obrigado!' },
  ],
};

let seq = 0;
async function cenario(opcoes: { assistente?: boolean; codParc?: number; sankhya?: boolean } = {}) {
  const { empresaId, canalId, departamentoId } = await criarEmpresaTeste();
  limparCacheErp(empresaId);
  limparCacheParceiros();
  esquecerSessoesSankhya(empresaId);
  const filial = await prisma.filial.create({ data: { empresaId, nome: 'Filial PA', codigo: '99', uf: 'PA' } });
  await prisma.numeroAutorizado.create({
    data: { empresaId, telefone: TELEFONE, telefoneChave: chaveTelefone(TELEFONE), nome: NOME, ativadoEm: agora, filialId: filial.id, assistente: opcoes.assistente ?? true, codParc: opcoes.codParc },
  });
  const fluxo = await prisma.fluxo.create({ data: { empresaId, nome: 'IA', definicao: DEF as unknown as Prisma.InputJsonObject, versao: 1, publicadoEm: agora } });
  const canal = await prisma.canal.update({ where: { id: canalId }, data: { fluxoId: fluxo.id } });
  const tabelas = [{ codigo: 'T', nome: 'Tab MT', uf: 'MT' }, { codigo: 'T_PA', nome: 'Tab PA', uf: 'PA', variacaoDe: 'T' }];
  await prisma.integracaoErp.create({
    data: opcoes.sankhya
      ? { empresaId, tipo: 'SANKHYA', ativo: true, config: { tabelas, sankhya: { modo: 'oauth' } }, credenciais: { token: cifrar('xt'), clientId: cifrar('cid'), clientSecret: cifrar('cs') } }
      : { empresaId, tipo: 'REST', ativo: true, config: { tabelas, rest: { url: erpUrl, autenticacao: 'nenhuma', caminhoLista: 'itens', campos: { codigo: 'cod', nome: 'descricao', unidade: 'un', estoque: 'saldo' }, precos: { T: 'mt', T_PA: 'pa' } } }, credenciais: {} },
  });
  const receber = (texto: string, depoisMs = 0) => {
    const quando = new Date(agora.getTime() + depoisMs);
    return receberMensagem(canal, { wamid: `wamid.ia.${++seq}`, de: TELEFONE, tipo: 'texto', texto, recebidaEm: quando }, quando, provedor);
  };
  return { empresaId, departamentoId, receber };
}
const saidasBot = async () =>
  (await prisma.mensagem.findMany({ where: { direcao: 'SAIDA', origem: 'BOT' }, orderBy: { id: 'asc' }, select: { texto: true } })).map((m) => m.texto);
const conversa = () => prisma.conversa.findFirstOrThrow({ orderBy: { id: 'desc' } });
const BUSCAR_CABO = { intencao: 'buscar', busca: 'cabo' };

test('texto livre: responde com o preço do estado da filial, e só as falas do cliente vão ao Gemini', async () => {
  const corpos = geminiFalso(() => BUSCAR_CABO);
  const { receber } = await cenario();
  await receber('oi');
  await receber('bom dia, tem cabo aí?');
  expect((await saidasBot()).at(-1)).toContain('(Tab PA): R$ 189,90');
  await receber('e o de 4mm?');
  expect(buscas[0]).toBe('cabo');
  expect(corpos).toHaveLength(2);
  expect(JSON.parse(corpos[1]).contents.map((c: { parts: { text: string }[] }) => c.parts[0].text)).toEqual(['bom dia, tem cabo aí?', 'e o de 4mm?']);
  for (const proibido of [NOME, TELEFONE, '189', '132', '1001', 'CABO 2,5MM', 'O que procura']) expect(corpos.join()).not.toContain(proibido);
});

test('número com o assistente desligado segue o outro caminho e não usa a IA', async () => {
  const corpos = geminiFalso(() => BUSCAR_CABO);
  const { receber } = await cenario({ assistente: false });
  await receber('oi');
  await receber('cabo');
  expect((await saidasBot())[0]).toBe('Digite o código:');
  expect((await saidasBot()).at(-1)).toContain('CABO 2,5MM');
  expect(corpos).toHaveLength(0);
});

test('Gemini fora do ar: o texto vira busca direta', async () => {
  geminiFalso(() => 500);
  const { receber } = await cenario();
  await receber('oi');
  await receber('bom dia, tem cabo?');
  expect(buscas).toEqual(['cabo']);
  expect((await saidasBot()).at(-1)).toContain('CABO 2,5MM');
});

test('parceiro inativo no Sankhya: recusa fixa, sem chamar a IA', async () => {
  const corpos = geminiFalso(
    () => BUSCAR_CABO,
    (corpo, url) =>
      url.endsWith('/authenticate')
        ? { access_token: 'AT1', expires_in: 300 }
        : { status: '1', responseBody: { entities: { total: '1', metadata: { fields: { field: [{ name: 'CODPARC' }, { name: 'ATIVO' }, { name: 'BLOQUEAR' }] } }, entity: { f0: { $: '77' }, f1: { $: 'N' }, f2: { $: 'N' } } } } },
  );
  const { receber } = await cenario({ codParc: 77, sankhya: true });
  await receber('oi');
  await receber('tem cabo?');
  expect((await saidasBot()).at(-1)).toBe(TEXTOS_ACESSO.negado);
  expect((await conversa()).status).toBe('FILA');
  expect(corpos).toHaveLength(0);
});

test('atendente assume enquanto a IA pensa: o bot não fala mais nada', async () => {
  geminiFalso(async () => {
    await prisma.conversa.updateMany({ data: { status: 'ATIVO' } });
    return BUSCAR_CABO;
  });
  const { receber } = await cenario();
  await receber('oi');
  const antes = await conversa();
  await receber('tem cabo?');
  expect(await saidasBot()).toEqual(['O que procura?']);
  const depois = await conversa();
  expect(depois.status).toBe('ATIVO');
  expect(depois.fluxoEstado).toEqual(antes.fluxoEstado);
});

test('mais de 10 mensagens no minuto: um aviso só, sem IA nem ERP; depois volta ao normal', async () => {
  const corpos = geminiFalso(() => ({ intencao: 'saudacao' }));
  const { receber } = await cenario();
  await receber('oi');
  for (let i = 0; i < 10; i++) await receber(`bom dia ${'a'.repeat(i + 1)}`);
  const antes = (await saidasBot()).length;
  await receber('mais uma');
  await receber('e outra');
  expect((await saidasBot()).slice(antes)).toEqual([TEXTO_MUITAS_MENSAGENS]);
  expect(corpos).toHaveLength(10);
  await receber('agora sim', 61_000);
  expect(corpos).toHaveLength(11);
});

test('duas mensagens seguidas sem entender: vai para a fila', async () => {
  geminiFalso(() => ({ intencao: 'nao_entendi' }));
  const { receber, departamentoId } = await cenario();
  await receber('oi');
  await receber('blá');
  await receber('blé');
  expect((await saidasBot()).slice(1)).toEqual([TEXTO_ASSISTENTE_NAO_ENTENDI, TEXTO_CHAMANDO_ATENDENTE]);
  expect(await conversa()).toMatchObject({ status: 'FILA', departamentoId });
});

test('limite: no máximo um aviso por minuto, e cada número tem o seu', () => {
  for (let i = 0; i < 10; i++) expect(permitirMensagem(-1, i * 1000)).toBe('sim');
  expect(permitirMensagem(-1, 10_000)).toBe('avisar');
  expect(permitirMensagem(-1, 20_000)).toBe('calar');
  expect(permitirMensagem(-2, 20_000)).toBe('sim');
  expect(permitirMensagem(-1, 60_500)).toBe('sim');
  expect(permitirMensagem(-1, 60_600)).toBe('calar');
});
