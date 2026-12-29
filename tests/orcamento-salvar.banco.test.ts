import type { Prisma } from '@prisma/client';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { limparArquivos, salvarArquivo } from '../lib/arquivos/armazenamento';
import { cifrar } from '../lib/cripto';
import { limparCacheErp } from '../lib/erp/consultar';
import { esquecerImagens } from '../lib/erp/imagem';
import { limparCacheParceiros } from '../lib/erp/parceiro';
import { esquecerSessoesSankhya } from '../lib/erp/sankhya';
import { prisma } from '../lib/prisma';
import { opcoesFila } from '../lib/whatsapp/fila';
import handlerArquivo from '../pages/api/arquivos/[id]';
import handlerAutorizado from '../pages/api/autorizados/[id]';
import handlerDaConversa from '../pages/api/conversas/[id]/orcamentos';
import handlerImagem from '../pages/api/erp/imagem';
import handlerOrcamento from '../pages/api/orcamentos/[id]/index';
import handlerEnviar from '../pages/api/orcamentos/[id]/enviar';
import handlerOrcamentos from '../pages/api/orcamentos/index';
import handlerOpcoes from '../pages/api/orcamentos/opcoes';
import { autorizarNumero, chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin, sessaoCom } from './banco';

opcoesFila.processarAoEnfileirar = false;

const TELEFONE = '5566988887777';
// Menor JPEG aceito pela assinatura; o PDF ignora imagem que não consegue abrir
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** Sankhya simulado: dois produtos, preços por NUTAB (1 = PSD MT, 3 = PSD PA) e foto só do 10 */
const erp = { preco10: 100, parceiroAtivo: true, fotos: 0, gravacoes: 0, forcarErroFoto: false };
function ligarErp() {
  const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', async (url: URL | string, init: RequestInit = {}) => {
    const u = String(url);
    if (u.endsWith('/authenticate')) return json({ access_token: 'AT1', expires_in: 300 });
    if (u.includes('.dbimage')) {
      erp.fotos++;
      if (erp.forcarErroFoto) throw new Error('sem rede');
      return new Response(u.includes('CODPROD=10.') ? new Uint8Array(JPEG) : null, { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    }
    const corpo = JSON.parse(String(init.body ?? '{}'));
    if (corpo.serviceName === 'CACSP.incluirNota') erp.gravacoes++;
    const ds = corpo.requestBody?.dataSet;
    const pedidos = (ds?.criteria?.parameter ?? []).map((p: { $: string }) => p.$) as string[];
    const linhas = (campos: string[], dados: (string | number)[][]) =>
      json({ status: '1', responseBody: { entities: { metadata: { fields: { field: campos.map((name) => ({ name })) } }, entity: dados.map((l) => Object.fromEntries(l.map((v, i) => [`f${i}`, { $: String(v) }]))) } } });
    switch (ds?.rootEntity) {
      case 'Produto': return linhas(['CODPROD', 'DESCRPROD', 'CODVOL'], [[10, 'PAINEL 550W', 'UN'], [20, 'CABO 6MM', 'MT']].filter((l) => pedidos.includes(String(l[0]))));
      case 'Estoque': return linhas(['CODPROD', 'CODEMP', 'ESTOQUE', 'RESERVADO'], [[10, 1, 5, 0], [20, 1, 90, 0]]);
      case 'TabelaPreco': return linhas(['NUTAB', 'CODTAB', 'DTVIGOR', 'CODTABORIG', 'PERCENTUAL'], [[1, 1, '01/01/2026', '', ''], [3, 3, '01/01/2026', '', '']]);
      case 'Excecao': return linhas(['CODPROD', 'NUTAB', 'VLRVENDA'], [[10, 1, erp.preco10], [10, 3, 200], [20, 3, 7]]);
      case 'Parceiro': return linhas(['CODPARC', 'ATIVO', 'BLOQUEAR'], [[77, erp.parceiroAtivo ? 'S' : 'N', 'N']]);
    }
    return json({ status: '0', statusMessage: 'inesperado' });
  });
}

beforeAll(() => { process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'orc-')); });
beforeEach(async () => {
  await limparBanco();
  Object.assign(erp, { preco10: 100, parceiroAtivo: true, fotos: 0, gravacoes: 0, forcarErroFoto: false });
  limparCacheParceiros();
  esquecerImagens();
  ligarErp();
});
afterEach(() => vi.unstubAllGlobals());

async function cenario() {
  const { empresaId, canalId } = await criarEmpresaTeste();
  esquecerSessoesSankhya(empresaId);
  limparCacheErp(empresaId);
  await prisma.integracaoErp.create({
    data: {
      empresaId, tipo: 'SANKHYA', ativo: true,
      config: { tabelas: [{ codigo: 'PSD', nome: 'PSD MT', codTab: 1, uf: 'MT' }, { codigo: 'PSD_PA', nome: 'PSD PA', codTab: 3, uf: 'PA', variacaoDe: 'PSD' }], sankhya: { modo: 'oauth', leitura: 'servicos' } } as Prisma.InputJsonObject,
      credenciais: { token: cifrar('xt'), clientId: cifrar('cid'), clientSecret: cifrar('cs') },
    },
  });
  const mt = await prisma.filial.create({ data: { empresaId, nome: 'Matriz', codigo: '1', uf: 'MT' } });
  const pa = await prisma.filial.create({ data: { empresaId, nome: 'Loja PA', codigo: '3', uf: 'PA' } });
  const numero = await autorizarNumero(empresaId, TELEFONE);
  await prisma.numeroAutorizado.update({ where: { id: numero.id }, data: { filialId: mt.id } });
  const { token } = await sessaoAdmin(empresaId);
  return { empresaId, canalId, token, numeroId: numero.id, mt: mt.id, pa: pa.id };
}
type Cenario = Awaited<ReturnType<typeof cenario>>;
const criar = (c: Cenario, corpo: Record<string, unknown> = {}, token = c.token) =>
  chamarRota(handlerOrcamentos, { metodo: 'POST', token, corpo: { numeroId: c.numeroId, tabela: 'PSD', itens: [{ codigo: '10', quantidade: 2.5, precoVisto: 100 }], ...corpo } });
const erroDe = (r: { corpo?: unknown }) => (r.corpo as { erro: string }).erro;
const mudar = (c: Cenario, id: number, situacao: string) => chamarRota(handlerOrcamento, { metodo: 'PATCH', token: c.token, query: { id: String(id) }, corpo: { situacao } });
const listar = async (c: Cenario, query: Record<string, string> = {}) => (await chamarRota(handlerOrcamentos, { metodo: 'GET', token: c.token, query })).corpo as { itens: { id: number; situacao: string }[]; total: number };

async function comConversa(c: Cenario, status: 'ATIVO' | 'FILA' = 'ATIVO', telefone = TELEFONE) {
  const contato = await prisma.contato.create({ data: { empresaId: c.empresaId, nome: 'João', telefone } });
  const conversa = await prisma.conversa.create({ data: { empresaId: c.empresaId, canalId: c.canalId, contatoId: contato.id, protocolo: `P${Math.random()}`, status } });
  await prisma.mensagem.create({ data: { conversaId: conversa.id, direcao: 'ENTRADA', origem: 'CONTATO', texto: 'oi', status: 'RECEBIDA' } });
  return { conversaId: conversa.id, contatoId: contato.id };
}

describe('criar', () => {
  test('guarda com o preço do ERP, pendente, com PDF e sem gravar nada no Sankhya', async () => {
    const c = await cenario();
    const r = await criar(c, { clienteNome: ' Maria ', clienteTelefone: '66 9999' });
    expect(r.status).toBe(201);
    const o = await prisma.orcamento.findFirstOrThrow({ include: { itens: true } });
    expect(r.corpo).toMatchObject({ id: o.id, numero: o.id, total: 250 });
    expect(o).toMatchObject({ status: 'SALVO', situacao: 'PENDENTE', nunota: null, tabelaNome: 'PSD MT', clienteNome: 'Maria', numeroAutorizadoId: c.numeroId });
    expect(o.arquivoId).not.toBeNull();
    expect(o.totalNota?.toNumber()).toBe(250);
    expect(o.itens[0]).toMatchObject({ codProd: 10, descricao: 'PAINEL 550W', unidade: 'UN' });
    expect(o.itens[0].precoUnitario?.toNumber()).toBe(100);
    expect(Math.round((o.validoAte!.getTime() - Date.now()) / 86400000)).toBe(7);
    expect(erp.gravacoes).toBe(0);
  });

  test('a filial do instalador define a tabela do estado', async () => {
    const c = await cenario();
    await prisma.numeroAutorizado.update({ where: { id: c.numeroId }, data: { filialId: c.pa } });
    const r = await criar(c, { itens: [{ codigo: '10', quantidade: 1, precoVisto: 200 }] });
    expect(r.corpo).toMatchObject({ total: 200 });
    expect((await prisma.orcamento.findFirstOrThrow()).tabelaNome).toBe('PSD PA');
  });

  test('preço mudou desde a busca: não salva e devolve o preço novo', async () => {
    const c = await cenario();
    erp.preco10 = 120;
    const r = await criar(c);
    expect(r.status).toBe(409);
    expect(r.corpo).toMatchObject({ precos: { 10: 120 } });
    expect(await prisma.orcamento.count()).toBe(0);
  });

  test('recusas: sem filial, sem preço na tabela, produto que não existe, quantidade, itens e parceiro inativo', async () => {
    const c = await cenario();
    const semPreco = await criar(c, { itens: [{ codigo: '20', quantidade: 1 }] });
    expect(semPreco.status).toBe(400);
    expect(erroDe(semPreco)).toBe('CABO 6MM está sem preço na tabela PSD MT.');
    expect(erroDe(await criar(c, { itens: [{ codigo: '99', quantidade: 1 }] }))).toBe('Produto 99 não encontrado ou inativo no ERP.');
    for (const quantidade of [0, -1, 100000, 'x']) expect((await criar(c, { itens: [{ codigo: '10', quantidade }] })).status).toBe(400);
    expect((await criar(c, { itens: [] })).status).toBe(400);
    expect((await criar(c, { itens: [{ codigo: '10', quantidade: 1 }, { codigo: '10', quantidade: 1 }] })).status).toBe(400);
    expect((await criar(c, { tabela: 'NADA' })).status).toBe(400);
    await prisma.numeroAutorizado.update({ where: { id: c.numeroId }, data: { filialId: null } });
    expect(erroDe(await criar(c))).toBe('Escolha a filial deste instalador em Números autorizados: ela define a tabela de preço.');
    await prisma.numeroAutorizado.update({ where: { id: c.numeroId }, data: { filialId: c.mt, codParc: 77 } });
    erp.parceiroAtivo = false;
    expect(erroDe(await criar(c))).toBe('Parceiro inativo ou bloqueado no Sankhya.');
    expect(await prisma.orcamento.count()).toBe(0);
  });

  test('outra empresa e filial restrita não alcançam o instalador; sem permissão é 403', async () => {
    const c = await cenario();
    const { empresaId: outra } = await criarEmpresaTeste();
    expect((await criar(c, {}, (await sessaoAdmin(outra)).token)).status).toBe(404);
    expect((await criar(c, {}, await sessaoCom(c.empresaId, ['orcamentos.ver'], [c.pa]))).status).toBe(404);
    expect((await criar(c, {}, await sessaoCom(c.empresaId, ['atendimento.ver']))).status).toBe(403);
  });

  test('foto que não vem não impede o orçamento', async () => {
    const c = await cenario();
    erp.forcarErroFoto = true;
    const r = await criar(c);
    expect(r.status).toBe(201);
    expect(r.corpo).toMatchObject({ arquivoId: expect.any(Number) });
  });
});

describe('opções da tela', () => {
  test('instaladores ativos com o estado e a conversa aberta já escolhida', async () => {
    const c = await cenario();
    await autorizarNumero(c.empresaId, '5566911112222', 'desativado');
    const { conversaId } = await comConversa(c);
    const r = await chamarRota(handlerOpcoes, { metodo: 'GET', token: c.token, query: { conversaId: String(conversaId) } });
    expect(r.corpo).toMatchObject({ numeroId: c.numeroId, instaladores: [{ id: c.numeroId, telefone: TELEFONE, filial: 'Matriz', uf: 'MT' }], tabelas: [{ codigo: 'PSD' }, { codigo: 'PSD_PA' }] });
    expect((r.corpo as { instaladores: unknown[] }).instaladores).toHaveLength(1);
  });
});

describe('situação e filtros', () => {
  test('atender, reabrir e cancelar movem entre os filtros', async () => {
    const c = await cenario();
    const id = ((await criar(c)).corpo as { id: number }).id;
    expect((await listar(c, { situacao: 'PENDENTE' })).total).toBe(1);
    expect((await mudar(c, id, 'ATENDIDO')).status).toBe(200);
    expect((await prisma.orcamento.findUniqueOrThrow({ where: { id } })).atendidoEm).not.toBeNull();
    expect((await listar(c, { situacao: 'PENDENTE' })).total).toBe(0);
    expect((await listar(c, { situacao: 'ATENDIDO' })).itens[0]).toMatchObject({ id, situacao: 'ATENDIDO' });
    await mudar(c, id, 'PENDENTE');
    expect((await prisma.orcamento.findUniqueOrThrow({ where: { id } })).atendidoEm).toBeNull();
    await mudar(c, id, 'CANCELADO');
    expect((await listar(c, { situacao: 'CANCELADO' })).total).toBe(1);
    expect((await listar(c)).total).toBe(1);
    expect((await mudar(c, id, 'OUTRA')).status).toBe(400);
  });

  test('gravado no Sankhya não é cancelado por aqui; em montagem não muda', async () => {
    const c = await cenario();
    const novo = (status: 'ENVIADO' | 'RASCUNHO') => prisma.orcamento.create({ data: { empresaId: c.empresaId, numeroAutorizadoId: c.numeroId, status } });
    expect(erroDe(await mudar(c, (await novo('ENVIADO')).id, 'CANCELADO'))).toBe('Este orçamento está no Sankhya: cancele por lá.');
    expect((await mudar(c, (await novo('RASCUNHO')).id, 'ATENDIDO')).status).toBe(400);
  });
});

describe('enviar por mensagem', () => {
  const enviar = (c: Cenario, id: number, contatoId?: number, token = c.token) => chamarRota(handlerEnviar, { metodo: 'POST', token, query: { id: String(id) }, corpo: { contatoId } });

  test('lista só contatos cadastrados com conversa e envia o PDF ao escolhido', async () => {
    const c = await cenario();
    const id = ((await criar(c)).corpo as { id: number }).id;
    const { conversaId, contatoId } = await comConversa(c);
    await comConversa(c, 'ATIVO', '5566933334444'); // sem cadastro
    const lista = await chamarRota(handlerEnviar, { metodo: 'GET', token: c.token, query: { id: String(id) } });
    expect(lista.corpo).toEqual([{ contatoId, nome: 'João', telefone: TELEFONE, doOrcamento: true }]);
    expect((await enviar(c, id, contatoId)).status).toBe(200);
    const m = await prisma.mensagem.findFirstOrThrow({ where: { conversaId, direcao: 'SAIDA' } });
    expect(m).toMatchObject({ texto: `Orçamento nº ${id}`, status: 'PENDENTE', tipo: 'documento' });
    expect(m.arquivoId).toBe((await prisma.orcamento.findUniqueOrThrow({ where: { id } })).arquivoId);
  });

  test('contato fora da lista, cancelado e quem não pode responder são recusados', async () => {
    const c = await cenario();
    const id = ((await criar(c)).corpo as { id: number }).id;
    const { contatoId } = await comConversa(c);
    expect((await enviar(c, id, 999999)).status).toBe(404);
    expect((await enviar(c, id, contatoId, await sessaoCom(c.empresaId, ['orcamentos.ver']))).status).toBe(403);
    await mudar(c, id, 'CANCELADO');
    expect(erroDe(await enviar(c, id, contatoId))).toBe('Orçamento cancelado não é enviado.');
    expect(await prisma.mensagem.count({ where: { direcao: 'SAIDA' } })).toBe(0);
  });

  test('na conversa: o salvo no painel aparece para enviar; cancelado não', async () => {
    const c = await cenario();
    const { conversaId } = await comConversa(c);
    const id = ((await criar(c, { conversaId })).corpo as { id: number }).id;
    const ver = () => chamarRota(handlerDaConversa, { metodo: 'GET', token: c.token, query: { id: String(conversaId) } });
    expect((await ver()).corpo).toMatchObject([{ id }]);
    await mudar(c, id, 'CANCELADO');
    expect((await ver()).corpo).toEqual([]);
  });

  test('conversa de outro cliente não é ligada ao orçamento', async () => {
    const c = await cenario();
    const { conversaId } = await comConversa(c, 'ATIVO', '5566933334444');
    expect((await criar(c, { conversaId })).status).toBe(400);
  });
});

describe('foto do produto', () => {
  const foto = (c: Cenario, codigo: string, token = c.token) => chamarRota(handlerImagem, { metodo: 'GET', token, query: { codigo } });
  test('com foto devolve a imagem e guarda; sem foto 204; código inválido 400', async () => {
    const c = await cenario();
    expect((await foto(c, '10')).status).toBe(200);
    await foto(c, '10');
    expect(erp.fotos).toBe(1);
    expect((await foto(c, '20')).status).toBe(204);
    expect((await foto(c, '10@X')).status).toBe(400);
    expect((await foto(c, '10', await sessaoCom(c.empresaId, ['interno.usar']))).status).toBe(403);
  });
  test('ERP fora do ar: 204, e tenta de novo na próxima', async () => {
    const c = await cenario();
    erp.forcarErroFoto = true;
    expect((await foto(c, '10')).status).toBe(204);
    erp.forcarErroFoto = false;
    expect((await foto(c, '10')).status).toBe(200);
  });
});

describe('logo e endereço do instalador', () => {
  const subir = async (c: Cenario, dados: Buffer, mime: string) => {
    const usuario = await prisma.usuario.findFirstOrThrow({ where: { empresaId: c.empresaId, superAdmin: true } });
    return salvarArquivo({ empresaId: c.empresaId, dados, nome: 'logo', mime, enviadoPorId: usuario.id });
  };
  const salvar = (c: Cenario, corpo: Record<string, unknown>) => chamarRota(handlerAutorizado, { metodo: 'PUT', token: c.token, query: { id: String(c.numeroId) }, corpo });

  test('guarda, mostra a quem faz orçamento e não some na limpeza', async () => {
    const c = await cenario();
    const logo = await subir(c, PNG, 'image/png');
    const r = await salvar(c, { endereco: 'Rua A, 10', logoArquivoId: logo.id });
    expect(r.corpo).toMatchObject({ autorizado: { endereco: 'Rua A, 10', logoArquivoId: logo.id } });
    await limparArquivos(new Date(Date.now() + 3 * 86400000));
    expect(await prisma.arquivo.count({ where: { id: logo.id } })).toBe(1);
    const abrir = async (permissoes: string[]) => (await chamarRota(handlerArquivo, { metodo: 'GET', token: await sessaoCom(c.empresaId, permissoes), query: { id: String(logo.id) } })).status;
    expect(await abrir(['interno.usar'])).toBe(404);
    expect((await salvar(c, { logoArquivoId: null })).corpo).toMatchObject({ autorizado: { logoArquivoId: null, endereco: 'Rua A, 10' } });
  });

  test('só imagem JPG ou PNG da própria empresa', async () => {
    const c = await cenario();
    const pdf = await subir(c, Buffer.from('%PDF-1'), 'application/pdf');
    expect(erroDe(await salvar(c, { logoArquivoId: pdf.id }))).toBe('A logo precisa ser uma imagem JPG ou PNG de até 2 MB.');
    expect((await salvar(c, { logoArquivoId: 999999 })).status).toBe(400);
  });
});
