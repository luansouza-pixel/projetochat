import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { salvarArquivo } from '../lib/arquivos/armazenamento';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { prisma } from '../lib/prisma';
import { opcoesFila } from '../lib/whatsapp/fila';
import handlerConversa from '../pages/api/conversas/[id]/index';
import handlerOrcamentos from '../pages/api/conversas/[id]/orcamentos';
import handlerProdutos from '../pages/api/conversas/[id]/produtos';
import handlerConversas from '../pages/api/conversas/index';
import handlerResposta from '../pages/api/respostas-rapidas/[id]';
import handlerRespostas from '../pages/api/respostas-rapidas/index';
import { autorizarNumero, chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin, sessaoCom } from './banco';

const erp = vi.hoisted(() => ({ consultarErp: vi.fn(), situacaoParceiro: vi.fn() }));
vi.mock('../lib/erp/consultar', async (original) => ({ ...(await original<object>()), consultarErp: erp.consultarErp }));
vi.mock('../lib/erp/parceiro', async (original) => ({ ...(await original<object>()), situacaoParceiro: erp.situacaoParceiro }));

opcoesFila.processarAoEnfileirar = false;
beforeEach(limparBanco);
afterEach(() => vi.clearAllMocks());

const TELEFONE = '5511988887777';
const DEF = { inicio: 'oi', passos: [{ id: 'oi', nome: 'Oi', tipo: 'mensagem', texto: 'Olá', proximo: 'fim' }, { id: 'fim', nome: 'Fim', tipo: 'encerrar' }] };

async function cenario(status: 'BOT' | 'FILA' | 'ATIVO' | 'FINALIZADO' = 'ATIVO') {
  const { empresaId, canalId } = await criarEmpresaTeste();
  const numero = await autorizarNumero(empresaId, TELEFONE);
  const { token, usuarioId } = await sessaoAdmin(empresaId);
  const contato = await prisma.contato.create({ data: { empresaId, nome: 'Instalador', telefone: TELEFONE } });
  const nova = (st: typeof status, extra: object = {}) =>
    prisma.conversa.create({ data: { empresaId, canalId, contatoId: contato.id, protocolo: `P-${Math.random()}`, status: st, operadorId: st === 'ATIVO' ? usuarioId : null, ...extra } });
  const conversa = await nova(status);
  await prisma.mensagem.create({ data: { conversaId: conversa.id, direcao: 'ENTRADA', origem: 'CONTATO', texto: 'oi', status: 'RECEBIDA' } });
  return { empresaId, canalId, numero, token, usuarioId, conversa, nova, id: String(conversa.id) };
}
const erro = (r: { corpo?: unknown }) => (r.corpo as { erro: string }).erro;

describe('lista de conversas', () => {
  type Lista = { conversas: { id: number; status: string; aguardandoOrcamento: boolean }[]; contagem: Record<string, number>; naoLidas: number };
  const listar = async (token: string, query: Record<string, string>) => (await chamarRota(handlerConversas, { metodo: 'GET', query, token })).corpo as Lista;

  test('comBot=1 traz as conversas do bot junto com as ativas; sem ele, só as ativas', async () => {
    const { token, conversa, nova } = await cenario('ATIVO');
    const doBot = await nova('BOT');
    await nova('FILA');
    expect((await listar(token, { status: 'ATIVO' })).conversas.map((c) => c.id)).toEqual([conversa.id]);
    expect((await listar(token, { status: 'ATIVO', comBot: '1' })).conversas.map((c) => c.id).sort()).toEqual([conversa.id, doBot.id].sort());
  });

  test('quem não vê todas não recebe conversas do bot de outros', async () => {
    const { empresaId, nova } = await cenario('BOT');
    const token = await sessaoCom(empresaId, ['atendimento.ver', 'atendimento.responder']);
    await nova('ATIVO');
    const r = await listar(token, { status: 'ATIVO', comBot: '1' });
    expect(r.conversas).toEqual([]);
  });

  test('naoLidas conta só conversas de atendente com mensagem não lida', async () => {
    const { token, nova } = await cenario('ATIVO');
    await nova('ATIVO', { naoLidas: 3 });
    await nova('BOT', { naoLidas: 5 });
    expect((await listar(token, { status: 'FILA' })).naoLidas).toBe(1);
  });

  test('aguardandoOrcamento: em montagem ou com erro sim, enviado não', async () => {
    const { token, empresaId, conversa } = await cenario('ATIVO');
    const marca = async () => (await listar(token, { status: 'ATIVO' })).conversas[0].aguardandoOrcamento;
    expect(await marca()).toBe(false);
    const o = await prisma.orcamento.create({ data: { empresaId, conversaId: conversa.id, status: 'RASCUNHO' } });
    expect(await marca()).toBe(true);
    await prisma.orcamento.update({ where: { id: o.id }, data: { status: 'ENVIADO' } });
    expect(await marca()).toBe(false);
  });
});

describe('retomar o bot', () => {
  const publicar = async (empresaId: number, canalId: number, publicadoEm: Date | null = new Date()) => {
    const f = await prisma.fluxo.create({ data: { empresaId, nome: 'F', definicao: DEF, publicadoEm } });
    await prisma.canal.update({ where: { id: canalId }, data: { fluxoId: f.id } });
  };
  const devolver = (id: string, token: string) => chamarRota(handlerConversa, { metodo: 'PATCH', query: { id }, corpo: { acao: 'devolver_bot' }, token });

  test('volta para o bot, recomeça o fluxo do início e registra na conversa', async () => {
    const { empresaId, canalId, token, id, conversa } = await cenario('ATIVO');
    await publicar(empresaId, canalId);
    await prisma.conversa.update({ where: { id: conversa.id }, data: { fluxoEstado: { passo: 'fim' } } });
    expect((await chamarRota(handlerConversa, { metodo: 'GET', query: { id }, token })).corpo).toMatchObject({ podeRetomarBot: true });
    expect((await devolver(id, token)).status).toBe(200);
    expect(await prisma.conversa.findUniqueOrThrow({ where: { id: conversa.id } })).toMatchObject({ status: 'BOT', fluxoEstado: null });
    expect((await prisma.mensagem.findFirst({ where: { origem: 'SISTEMA' } }))?.texto).toBe('Bot retomado por Admin Teste');
  });

  test('sem fluxo publicado no canal recusa e a tela não oferece', async () => {
    const { empresaId, canalId, token, id, conversa } = await cenario('ATIVO');
    await publicar(empresaId, canalId, null);
    expect((await chamarRota(handlerConversa, { metodo: 'GET', query: { id }, token })).corpo).toMatchObject({ podeRetomarBot: false });
    const r = await devolver(id, token);
    expect(r.status).toBe(400);
    expect(erro(r)).toContain('fluxo');
    expect((await prisma.conversa.findUniqueOrThrow({ where: { id: conversa.id } })).status).toBe('ATIVO');
  });

  test('conversa de outro atendente: 403; conversa finalizada: 409', async () => {
    const a = await cenario('ATIVO');
    await publicar(a.empresaId, a.canalId);
    const outro = await sessaoCom(a.empresaId, ['atendimento.ver', 'atendimento.responder', 'atendimento.todas']);
    expect((await devolver(a.id, outro)).status).toBe(403);
    await prisma.conversa.update({ where: { id: a.conversa.id }, data: { status: 'FINALIZADO' } });
    expect((await devolver(a.id, a.token)).status).toBe(409);
  });
});

describe('orçamentos da conversa', () => {
  beforeEach(() => {
    process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'arquivos-'));
  });
  async function comOrcamentos() {
    const c = await cenario('ATIVO');
    const pdf = await salvarArquivo({ empresaId: c.empresaId, dados: Buffer.from('%PDF-1.7 x'), nome: 'o.pdf', mime: 'application/pdf' });
    const outroNumero = await autorizarNumero(c.empresaId, '5511977776666');
    const antiga = await c.nova('FINALIZADO');
    const meu = await prisma.orcamento.create({ data: { empresaId: c.empresaId, numeroAutorizadoId: c.numero.id, conversaId: antiga.id, status: 'ENVIADO', nunota: 10, clienteNome: 'Maria', totalNota: new Prisma.Decimal('99.9'), arquivoId: pdf.id } });
    const deOutro = await prisma.orcamento.create({ data: { empresaId: c.empresaId, numeroAutorizadoId: outroNumero.id, status: 'ENVIADO', nunota: 11, arquivoId: pdf.id } });
    await prisma.orcamento.create({ data: { empresaId: c.empresaId, numeroAutorizadoId: c.numero.id, status: 'RASCUNHO' } });
    return { ...c, meu, deOutro };
  }
  const enviar = (id: string, token: string, orcamentoId: number) => chamarRota(handlerOrcamentos, { metodo: 'POST', query: { id }, corpo: { orcamentoId }, token });

  test('lista só os gravados do número desta conversa', async () => {
    const { id, token, meu } = await comOrcamentos();
    const r = await chamarRota(handlerOrcamentos, { metodo: 'GET', query: { id }, token });
    expect(r.corpo).toEqual([expect.objectContaining({ id: meu.id, nunota: 10, clienteNome: 'Maria', totalNota: 99.9 })]);
  });

  test('envia o PDF na conversa aberta, mesmo que o orçamento seja de outra conversa do cliente', async () => {
    const { id, token, meu, conversa } = await comOrcamentos();
    expect((await enviar(id, token, meu.id)).status).toBe(200);
    const m = await prisma.mensagem.findFirstOrThrow({ where: { direcao: 'SAIDA' } });
    expect(m).toMatchObject({ conversaId: conversa.id, tipo: 'documento', arquivoId: meu.arquivoId, origem: 'OPERADOR' });
  });

  test('orçamento de outro cliente: 404 e nada sai', async () => {
    const { id, token, deOutro } = await comOrcamentos();
    expect((await enviar(id, token, deOutro.id)).status).toBe(404);
    expect(await prisma.mensagem.count({ where: { direcao: 'SAIDA' } })).toBe(0);
  });

  test('conversa que não está em atendimento: 400', async () => {
    const { id, token, meu, conversa } = await comOrcamentos();
    await prisma.conversa.update({ where: { id: conversa.id }, data: { status: 'BOT' } });
    expect((await enviar(id, token, meu.id)).status).toBe(400);
  });
});

describe('produto para a conversa', () => {
  const produto = { codigo: '20836', nome: 'CABO PP', unidade: 'MT', estoque: 200, precos: { PSD: 15.77, PSD_PA: 17 } };
  const tabelas = [{ codigo: 'PSD', nome: 'PSD MT', uf: 'MT' }, { codigo: 'PSD_PA', nome: 'PSD PA', uf: 'PA', variacaoDe: 'PSD' }];
  const buscar = (id: string, token: string) => chamarRota(handlerProdutos, { metodo: 'GET', query: { id, busca: 'cabo' }, token });
  beforeEach(() => {
    erp.consultarErp.mockResolvedValue({ produtos: [produto], total: 1, config: { tabelas } });
    erp.situacaoParceiro.mockResolvedValue('ativo');
  });

  test('o preço é o da tabela do estado da filial do cliente', async () => {
    const { empresaId, numero, id, token } = await cenario();
    const filial = await prisma.filial.create({ data: { empresaId, nome: 'Belém', codigo: '25', uf: 'PA' } });
    await prisma.numeroAutorizado.update({ where: { id: numero.id }, data: { filialId: filial.id } });
    const r = (await buscar(id, token)).corpo as { produtos: { texto: string; preco: number }[]; tabela: string };
    expect(r.tabela).toBe('PSD PA');
    expect(r.produtos[0]).toMatchObject({ codigo: '20836', preco: 17, estoque: 200 });
    expect(r.produtos[0].texto).toContain('R$ 17,00');
  });

  test('sem filial não mostra preço', async () => {
    const { id, token } = await cenario();
    const r = (await buscar(id, token)).corpo as { produtos: { texto: string; preco: number | null }[]; tabela: string | null };
    expect(r).toMatchObject({ tabela: null, produtos: [{ preco: null }] });
    expect(r.produtos[0].texto).not.toContain('R$');
  });

  test('parceiro inativo no Sankhya: recusa sem consultar', async () => {
    const { numero, id, token } = await cenario();
    await prisma.numeroAutorizado.update({ where: { id: numero.id }, data: { codParc: 77 } });
    erp.situacaoParceiro.mockResolvedValue('inativo');
    expect((await buscar(id, token)).status).toBe(400);
    expect(erp.consultarErp).not.toHaveBeenCalled();
  });

  test('exige a permissão de produtos', async () => {
    const { empresaId, id } = await cenario();
    const token = await sessaoCom(empresaId, ['atendimento.ver', 'atendimento.todas']);
    expect((await buscar(id, token)).status).toBe(403);
  });
});

describe('respostas rápidas', () => {
  const criar = (token: string, corpo: object) => chamarRota(handlerRespostas, { metodo: 'POST', corpo, token });

  test('cria, lista em ordem, edita e exclui; o atalho perde a barra e as maiúsculas', async () => {
    const { token } = await cenario();
    const r = await criar(token, { atalho: '/Prazo', texto: 'Entregamos em 2 dias.' });
    expect(r.status).toBe(201);
    const { id } = r.corpo as { id: number };
    await criar(token, { atalho: 'horario', texto: 'Das 8h às 18h.' });
    const lista = async () => ((await chamarRota(handlerRespostas, { metodo: 'GET', token })).corpo as { atalho: string }[]).map((x) => x.atalho);
    expect(await lista()).toEqual(['horario', 'prazo']);
    expect((await chamarRota(handlerResposta, { metodo: 'PUT', query: { id: String(id) }, corpo: { atalho: 'entrega', texto: 'x' }, token })).status).toBe(200);
    expect((await chamarRota(handlerResposta, { metodo: 'DELETE', query: { id: String(id) }, token })).status).toBe(200);
    expect(await lista()).toEqual(['horario']);
  });

  test('atalho repetido 409; atalho com espaço ou vazio 400', async () => {
    const { token } = await cenario();
    await criar(token, { atalho: 'prazo', texto: 'a' });
    expect((await criar(token, { atalho: '/PRAZO', texto: 'b' })).status).toBe(409);
    expect((await criar(token, { atalho: 'dois nomes', texto: 'b' })).status).toBe(400);
    expect((await criar(token, { atalho: '/', texto: 'b' })).status).toBe(400);
  });

  test('atendente lê e não altera; outra empresa não alcança', async () => {
    const { token, empresaId } = await cenario();
    const { id } = (await criar(token, { atalho: 'prazo', texto: 'a' })).corpo as { id: number };
    const atendente = await sessaoCom(empresaId, ['atendimento.ver', 'atendimento.responder']);
    expect((await chamarRota(handlerRespostas, { metodo: 'GET', token: atendente })).status).toBe(200);
    expect((await criar(atendente, { atalho: 'x', texto: 'a' })).status).toBe(403);
    const outra = await criarEmpresaTeste();
    const { token: deFora } = await sessaoAdmin(outra.empresaId);
    expect((await chamarRota(handlerResposta, { metodo: 'DELETE', query: { id: String(id) }, token: deFora })).status).toBe(404);
    expect(await prisma.respostaRapida.count()).toBe(1);
  });
});
