import type { Prisma } from '@prisma/client';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { cifrar } from '../lib/cripto';
import { limparCacheErp } from '../lib/erp/consultar';
import { TEXTO_CHAMANDO_ATENDENTE, TEXTO_CONSULTA_INDISPONIVEL } from '../lib/fluxo/motor';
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

test('encontrou: responde com o preço da tabela do passo e o disponível, e segue o fluxo', async () => {
  const { receber } = await cenario();
  await receber('oi');
  await receber('1001');
  expect(await saidasBot()).toEqual([
    'Digite o código ou nome:',
    'Encontrei este produto:\n\n*1001 - CABO 2,5MM*\nPreço de referência (PSCF 30%): R$ 132,93 / RL\nDisponível: 35 RL',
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
