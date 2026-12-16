import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { beforeEach, describe, expect, test } from 'vitest';
import { salvarArquivo } from '../lib/arquivos/armazenamento';
import { MSG_AGUARDANDO_CODIGO } from '../lib/acesso/verificar';
import { prisma } from '../lib/prisma';
import { MSG_FORA_DA_JANELA, opcoesFila } from '../lib/whatsapp/fila';
import handlerConversa from '../pages/api/conversas/[id]/index';
import handlerMensagens from '../pages/api/conversas/[id]/mensagens';
import { autorizarNumero, chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin } from './banco';

opcoesFila.processarAoEnfileirar = false;

beforeEach(limparBanco);

async function cenario(opcoes: { acesso: 'ativado' | 'aguardando'; status: 'BOT' | 'FILA' | 'ATIVO'; entradaHaHoras?: number }) {
  const { empresaId, canalId } = await criarEmpresaTeste();
  await autorizarNumero(empresaId, '5511988887777', opcoes.acesso);
  const { token, usuarioId } = await sessaoAdmin(empresaId);
  const contato = await prisma.contato.create({ data: { empresaId, nome: 'Instalador', telefone: '5511988887777' } });
  const conversa = await prisma.conversa.create({
    data: {
      empresaId,
      canalId,
      contatoId: contato.id,
      protocolo: `P-${Math.random()}`,
      status: opcoes.status,
      operadorId: opcoes.status === 'ATIVO' ? usuarioId : null,
    },
  });
  await prisma.mensagem.create({
    data: {
      conversaId: conversa.id,
      direcao: 'ENTRADA',
      origem: 'CONTATO',
      texto: 'oi',
      status: 'RECEBIDA',
      criadoEm: new Date(Date.now() - (opcoes.entradaHaHoras ?? 1) * 3600000),
    },
  });
  return { conversa, token, usuarioId, empresaId, id: String(conversa.id) };
}

const statusDa = async (conversaId: number) => (await prisma.conversa.findUniqueOrThrow({ where: { id: conversaId } })).status;

test('não deixa assumir conversa no bot de número que ainda não ativou o código', async () => {
  const { conversa, token, id } = await cenario({ acesso: 'aguardando', status: 'BOT' });
  const r = await chamarRota(handlerConversa, { metodo: 'PATCH', query: { id }, corpo: { acao: 'assumir' }, token });
  expect(r.status).toBe(400);
  expect((r.corpo as { erro: string }).erro).toBe(MSG_AGUARDANDO_CODIGO);
  expect(await statusDa(conversa.id)).toBe('BOT');
});

test('assume conversa no bot de número já ativado', async () => {
  const { conversa, token, id } = await cenario({ acesso: 'ativado', status: 'BOT' });
  const r = await chamarRota(handlerConversa, { metodo: 'PATCH', query: { id }, corpo: { acao: 'assumir' }, token });
  expect(r.status).toBe(200);
  expect(await statusDa(conversa.id)).toBe('ATIVO');
});

test('responder fora da janela de 24h devolve o motivo na hora e não grava a mensagem', async () => {
  const { conversa, token, id } = await cenario({ acesso: 'ativado', status: 'ATIVO', entradaHaHoras: 25 });
  const r = await chamarRota(handlerMensagens, { metodo: 'POST', query: { id }, corpo: { texto: 'oi' }, token });
  expect(r.status).toBe(400);
  expect((r.corpo as { erro: string }).erro).toBe(MSG_FORA_DA_JANELA);
  expect(await prisma.mensagem.count({ where: { conversaId: conversa.id, direcao: 'SAIDA' } })).toBe(0);
});

test('responder dentro da janela entra na fila', async () => {
  const { token, id } = await cenario({ acesso: 'ativado', status: 'ATIVO' });
  const r = await chamarRota(handlerMensagens, { metodo: 'POST', query: { id }, corpo: { texto: 'oi' }, token });
  expect(r.status).toBe(201);
  expect(r.corpo).toMatchObject({ status: 'PENDENTE', texto: 'oi' });
});

test('o polling traz a mudança de status de mensagens que já estão na tela', async () => {
  const { conversa, token, id } = await cenario({ acesso: 'ativado', status: 'ATIVO' });
  const saida = await prisma.mensagem.create({
    data: { conversaId: conversa.id, direcao: 'SAIDA', origem: 'OPERADOR', texto: 'olá', status: 'ENVIADA', conteudo: { tipo: 'texto', texto: 'olá' } },
  });
  await prisma.mensagem.update({ where: { id: saida.id }, data: { status: 'LIDA' } });
  const r = await chamarRota(handlerMensagens, {
    metodo: 'GET',
    query: { id, depois: String(saida.id), acompanhar: String(saida.id) },
    token,
  });
  expect(r.corpo).toEqual([expect.objectContaining({ id: saida.id, status: 'LIDA' })]);
});

describe('enviar arquivo e localização', () => {
  const pdf = Buffer.from('%PDF-1.7 orçamento');
  beforeEach(() => {
    process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'arquivos-'));
  });
  const enviar = (id: string, token: string, corpo: unknown) => chamarRota(handlerMensagens, { metodo: 'POST', query: { id }, corpo, token });
  const erro = (r: { corpo?: unknown }) => (r.corpo as { erro: string }).erro;

  test('PDF do próprio usuário: 201 com tipo documento e resumo do arquivo, sem caminho', async () => {
    const { token, id, usuarioId, empresaId } = await cenario({ acesso: 'ativado', status: 'ATIVO' });
    const a = await salvarArquivo({ empresaId, dados: pdf, nome: 'orc.pdf', mime: 'application/pdf', enviadoPorId: usuarioId });
    const r = await enviar(id, token, { arquivoId: a.id, texto: 'segue o orçamento' });
    expect(r.status).toBe(201);
    expect(r.corpo).toMatchObject({ tipo: 'documento', texto: 'segue o orçamento', arquivo: { id: a.id, nome: 'orc.pdf', mime: 'application/pdf', tamanho: pdf.length }, localizacao: null });
    expect(JSON.stringify(r.corpo)).not.toContain(a.caminho);
    expect(JSON.stringify(r.corpo)).not.toContain('conteudo');
  });

  test('arquivo de outro usuário ou já usado → 400 Arquivo inválido.', async () => {
    const { token, id, empresaId, usuarioId } = await cenario({ acesso: 'ativado', status: 'ATIVO' });
    const deOutro = await salvarArquivo({ empresaId, dados: pdf, nome: 'a.pdf', mime: 'application/pdf' });
    let r = await enviar(id, token, { arquivoId: deOutro.id });
    expect(r.status).toBe(400);
    expect(erro(r)).toBe('Arquivo inválido.');

    const meu = await salvarArquivo({ empresaId, dados: pdf, nome: 'b.pdf', mime: 'application/pdf', enviadoPorId: usuarioId });
    expect((await enviar(id, token, { arquivoId: meu.id })).status).toBe(201);
    r = await enviar(id, token, { arquivoId: meu.id });
    expect(r.status).toBe(400);
    expect(erro(r)).toBe('Arquivo inválido.');
  });

  test('localização válida, inválida e combinações proibidas', async () => {
    const { token, id, empresaId, usuarioId } = await cenario({ acesso: 'ativado', status: 'ATIVO' });
    const ok = await enviar(id, token, { localizacao: { latitude: -23.5, longitude: -46.6, nome: 'Obra' } });
    expect(ok.status).toBe(201);
    expect(ok.corpo).toMatchObject({ tipo: 'localizacao', texto: '[localização] Obra', localizacao: { latitude: -23.5, longitude: -46.6, nome: 'Obra' }, arquivo: null });

    const ruim = await enviar(id, token, { localizacao: { latitude: 200, longitude: 0 } });
    expect(ruim.status).toBe(400);
    expect(erro(ruim)).toBe('Localização inválida.');

    expect((await enviar(id, token, { texto: 'oi', localizacao: { latitude: 1, longitude: 1 } })).status).toBe(400);
    const a = await salvarArquivo({ empresaId, dados: pdf, nome: 'c.pdf', mime: 'application/pdf', enviadoPorId: usuarioId });
    expect((await enviar(id, token, { arquivoId: a.id, localizacao: { latitude: 1, longitude: 1 } })).status).toBe(400);
    expect((await enviar(id, token, { interna: true, arquivoId: a.id })).status).toBe(400);
    expect((await enviar(id, token, {})).status).toBe(400);
  });

  test('o GET traz arquivo e localização no formato da tela', async () => {
    const { token, id } = await cenario({ acesso: 'ativado', status: 'ATIVO' });
    await enviar(id, token, { localizacao: { latitude: 1, longitude: 2 } });
    const r = await chamarRota(handlerMensagens, { metodo: 'GET', query: { id }, token });
    const ultima = (r.corpo as Record<string, unknown>[]).at(-1)!;
    expect(ultima).toMatchObject({ tipo: 'localizacao', localizacao: { latitude: 1, longitude: 2 }, arquivo: null });
    expect(ultima).not.toHaveProperty('conteudo');
  });
});

test('áudio para o cliente não aceita legenda (o WhatsApp não mostra)', async () => {
  process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'arquivos-'));
  const { token, id, empresaId, usuarioId } = await cenario({ acesso: 'ativado', status: 'ATIVO' });
  const a = await salvarArquivo({ empresaId, dados: Buffer.from('OggS..'), nome: 'voz.ogg', mime: 'audio/ogg', enviadoPorId: usuarioId });
  const r = await chamarRota(handlerMensagens, { metodo: 'POST', query: { id }, corpo: { arquivoId: a.id, texto: 'ouça' }, token });
  expect(r.status).toBe(400);
  expect((r.corpo as { erro: string }).erro).toBe('Áudio não leva legenda.');
  const semLegenda = await chamarRota(handlerMensagens, { metodo: 'POST', query: { id }, corpo: { arquivoId: a.id }, token });
  expect(semLegenda.status).toBe(201);
});
