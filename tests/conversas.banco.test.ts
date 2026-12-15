import { beforeEach, expect, test } from 'vitest';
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
  return { conversa, token, id: String(conversa.id) };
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
