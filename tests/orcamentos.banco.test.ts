import { beforeEach, expect, test } from 'vitest';
import { prisma } from '../lib/prisma';
import { inicioDoMes, resumoDoMes } from '../lib/orcamento/api';
import { MSG_FORA_DA_JANELA, opcoesFila } from '../lib/whatsapp/fila';
import handlerOrcamento from '../pages/api/orcamentos/[id]/index';
import handlerReenviar from '../pages/api/orcamentos/[id]/reenviar';
import handlerOrcamentos from '../pages/api/orcamentos/index';
import { autorizarNumero, chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin, sessaoCom } from './banco';

beforeEach(limparBanco);
opcoesFila.processarAoEnfileirar = false;

type Lista = { itens: { id: number; nunota: number | null; status: string; teste: boolean; instalador: string | null; clienteNome: string | null; totalNota: number | null }[]; total: number };

async function cenario() {
  const { empresaId } = await criarEmpresaTeste();
  const matriz = await prisma.filial.create({ data: { empresaId, nome: 'Matriz', codigo: '1' } });
  const loja = await prisma.filial.create({ data: { empresaId, nome: 'Loja', codigo: '2' } });
  const joao = await autorizarNumero(empresaId, '5511988887777');
  await prisma.numeroAutorizado.update({ where: { id: joao.id }, data: { nome: 'João', filialId: matriz.id } });
  const pedro = await autorizarNumero(empresaId, '5511977776666');
  await prisma.numeroAutorizado.update({ where: { id: pedro.id }, data: { nome: 'Pedro', filialId: loja.id } });

  const criar = (d: { numero: number; status: 'ENVIADO' | 'ERRO' | 'RASCUNHO'; nunota?: number; teste?: boolean; criadoEm: string }) =>
    prisma.orcamento.create({
      data: {
        empresaId,
        numeroAutorizadoId: d.numero,
        status: d.status,
        nunota: d.nunota ?? null,
        teste: d.teste ?? false,
        clienteNome: 'Cliente',
        totalNota: d.nunota ? 100 : null,
        criadoEm: new Date(d.criadoEm),
        itens: { create: [{ codProd: 1, descricao: 'CABO', unidade: 'RL', quantidade: 2, ordem: 1 }] },
      },
    });
  const a = await criar({ numero: joao.id, status: 'ENVIADO', nunota: 5001, criadoEm: '2026-12-10T12:00:00Z' });
  const b = await criar({ numero: pedro.id, status: 'ENVIADO', nunota: 5002, teste: true, criadoEm: '2026-12-15T12:00:00Z' });
  const c = await criar({ numero: joao.id, status: 'ERRO', criadoEm: '2026-12-16T12:00:00Z' });
  const rascunho = await criar({ numero: joao.id, status: 'RASCUNHO', criadoEm: '2026-12-16T13:00:00Z' });
  const { token } = await sessaoAdmin(empresaId);
  return { empresaId, token, ids: { a: a.id, b: b.id, c: c.id, rascunho: rascunho.id }, filiais: { matriz: matriz.id, loja: loja.id } };
}

const listar = async (token: string, query: Record<string, string> = {}) => {
  const r = await chamarRota(handlerOrcamentos, { metodo: 'GET', query, token });
  return { status: r.status, corpo: r.corpo as Lista };
};

test('lista os mais recentes primeiro, sem rascunhos, com instalador e total', async () => {
  const { token, ids } = await cenario();
  const { status, corpo } = await listar(token);
  expect(status).toBe(200);
  expect(corpo.total).toBe(3);
  expect(corpo.itens.map((o) => o.id)).toEqual([ids.c, ids.b, ids.a]);
  expect(corpo.itens[1]).toMatchObject({ nunota: 5002, teste: true, instalador: 'Pedro', totalNota: 100 });
});

test('filtra por status, instalador e período', async () => {
  const { token, ids } = await cenario();
  expect((await listar(token, { status: 'ERRO' })).corpo.itens.map((o) => o.id)).toEqual([ids.c]);
  expect((await listar(token, { status: 'RASCUNHO' })).corpo.itens.map((o) => o.id)).toEqual([ids.rascunho]);
  expect((await listar(token, { instalador: 'pedr' })).corpo.itens.map((o) => o.id)).toEqual([ids.b]);
  expect((await listar(token, { de: '2026-12-11', ate: '2026-12-15' })).corpo.itens.map((o) => o.id)).toEqual([ids.b]);
  // só os de teste (NUNOTAs para o TI apagar no Sankhya)
  expect((await listar(token, { teste: '1' })).corpo.itens.map((o) => o.nunota)).toEqual([5002]);
});

test('detalhe traz itens; orçamento de outra empresa é 404', async () => {
  const { token, ids } = await cenario();
  const r = await chamarRota(handlerOrcamento, { metodo: 'GET', query: { id: String(ids.a) }, token });
  expect(r.status).toBe(200);
  expect(r.corpo).toMatchObject({ id: ids.a, nunota: 5001, itens: [{ codProd: 1, descricao: 'CABO', quantidade: 2 }], arquivo: null });

  const { empresaId: outra } = await criarEmpresaTeste();
  const { token: tokenOutra } = await sessaoAdmin(outra);
  expect((await chamarRota(handlerOrcamento, { metodo: 'GET', query: { id: String(ids.a) }, token: tokenOutra })).status).toBe(404);
  expect((await listar(tokenOutra)).corpo.total).toBe(0);
});

test('sem a permissão "Ver orçamentos" é 403', async () => {
  const { empresaId, ids } = await cenario();
  const operador = await sessaoCom(empresaId, ['atendimento.ver', 'atendimento.responder']);
  expect((await listar(operador)).status).toBe(403);
  expect((await chamarRota(handlerOrcamento, { metodo: 'GET', query: { id: String(ids.a) }, token: operador })).status).toBe(403);
});

test('usuário com filial restrita não vê orçamento de número de outra filial', async () => {
  const { empresaId, ids, filiais } = await cenario();
  const daMatriz = await sessaoCom(empresaId, ['orcamentos.ver'], [filiais.matriz]);
  expect((await listar(daMatriz)).corpo.itens.map((o) => o.id)).toEqual([ids.c, ids.a]);
  expect((await chamarRota(handlerOrcamento, { metodo: 'GET', query: { id: String(ids.b) }, token: daMatriz })).status).toBe(404);
});

test('busca por parte do nome do cliente', async () => {
  const { token, ids } = await cenario();
  await prisma.orcamento.update({ where: { id: ids.a }, data: { clienteNome: 'Maria Souza' } });
  await prisma.orcamento.update({ where: { id: ids.b }, data: { clienteNome: 'João Lima' } });
  expect((await listar(token, { cliente: 'mar' })).corpo.itens.map((o) => o.id)).toEqual([ids.a]);
});

test('início do mês no horário de Brasília', () => {
  expect(inicioDoMes(new Date('2026-12-21T12:00:00Z')).toISOString()).toBe('2026-12-01T03:00:00.000Z');
  // 1º de janeiro às 01:00 em Brasília ainda é 31/12 em UTC-0... e já é janeiro em Brasília
  expect(inicioDoMes(new Date('2027-01-01T04:00:00Z')).toISOString()).toBe('2027-01-01T03:00:00.000Z');
  expect(inicioDoMes(new Date('2027-01-01T02:00:00Z')).toISOString()).toBe('2026-12-01T03:00:00.000Z');
});

test('resumo do mês conta só o mês corrente e só o que o usuário vê', async () => {
  const { empresaId, ids, filiais } = await cenario();
  await prisma.orcamento.update({ where: { id: ids.a }, data: { criadoEm: new Date('2026-11-30T12:00:00Z') } });
  const agora = new Date('2026-12-21T12:00:00Z');
  const ctxAdmin = { empresaId, filiais: null } as never;
  expect(await resumoDoMes(ctxAdmin, agora)).toEqual({ enviados: 1, comErro: 1, emMontagem: 1, totalEnviado: 100 });
  const ctxMatriz = { empresaId, filiais: [filiais.matriz] } as never;
  expect(await resumoDoMes(ctxMatriz, agora)).toEqual({ enviados: 0, comErro: 1, emMontagem: 1, totalEnviado: 0 });
});

async function enviadoComConversa(empresaId: number, orcamentoId: number, comConversa: boolean, comPdf: boolean, ultimaEntradaHa: number | null = 1) {
  const canal = await prisma.canal.findFirstOrThrow({ where: { empresaId } });
  const { numeroAutorizado } = await prisma.orcamento.findUniqueOrThrow({ where: { id: orcamentoId }, include: { numeroAutorizado: true } });
  const telefone = numeroAutorizado!.telefone;
  const contato = (await prisma.contato.findFirst({ where: { empresaId, telefone } })) ?? (await prisma.contato.create({ data: { empresaId, nome: 'Instalador', telefone } }));
  const conversa = comConversa ? await prisma.conversa.create({ data: { empresaId, canalId: canal.id, contatoId: contato.id, protocolo: `P-${Math.random()}`, status: 'ATIVO' } }) : null;
  if (conversa && ultimaEntradaHa !== null) {
    await prisma.mensagem.create({
      data: { conversaId: conversa.id, direcao: 'ENTRADA', origem: 'CONTATO', texto: 'oi', status: 'RECEBIDA', criadoEm: new Date(Date.now() - ultimaEntradaHa * 3600000) },
    });
  }
  const arquivo = comPdf
    ? await prisma.arquivo.create({ data: { empresaId, nome: 'orcamento.pdf', mime: 'application/pdf', tamanho: 10, caminho: `${empresaId}/${Math.random()}` } })
    : null;
  await prisma.orcamento.update({ where: { id: orcamentoId }, data: { conversaId: conversa?.id ?? null, arquivoId: arquivo?.id ?? null } });
  return { conversaId: conversa?.id ?? null, arquivoId: arquivo?.id ?? null };
}

test('reenviar põe o PDF na fila da conversa do instalador', async () => {
  const { empresaId, token, ids } = await cenario();
  const { conversaId, arquivoId } = await enviadoComConversa(empresaId, ids.a, true, true);
  const r = await chamarRota(handlerReenviar, { metodo: 'POST', query: { id: String(ids.a) }, token });
  expect(r.status).toBe(200);
  const msgs = await prisma.mensagem.findMany({ where: { conversaId: conversaId!, direcao: 'SAIDA' } });
  expect(msgs).toHaveLength(1);
  expect(msgs[0]).toMatchObject({ direcao: 'SAIDA', status: 'PENDENTE', arquivoId, origem: 'OPERADOR' });
  expect(msgs[0].texto).toBe('Orçamento nº 5001');
});

test('reenviar sem conversa, sem PDF ou fora de ENVIADO é recusado', async () => {
  const { empresaId, token, ids } = await cenario();
  await enviadoComConversa(empresaId, ids.a, false, true);
  const semConversa = await chamarRota(handlerReenviar, { metodo: 'POST', query: { id: String(ids.a) }, token });
  expect(semConversa.status).toBe(400);
  expect((semConversa.corpo as { erro: string }).erro).toBe('Orçamento sem conversa de WhatsApp: não há para quem reenviar.');

  await enviadoComConversa(empresaId, ids.b, true, false);
  const semPdf = await chamarRota(handlerReenviar, { metodo: 'POST', query: { id: String(ids.b) }, token });
  expect((semPdf.corpo as { erro: string }).erro).toBe('Orçamento sem PDF.');

  await enviadoComConversa(empresaId, ids.c, true, true);
  const comErro = await chamarRota(handlerReenviar, { metodo: 'POST', query: { id: String(ids.c) }, token });
  expect((comErro.corpo as { erro: string }).erro).toBe('Só orçamentos enviados podem ser reenviados.');
  expect(await prisma.mensagem.count({ where: { direcao: 'SAIDA' } })).toBe(0);
});

test('reenviar exige também responder conversas', async () => {
  const { empresaId, ids } = await cenario();
  await enviadoComConversa(empresaId, ids.a, true, true);
  const soVer = await sessaoCom(empresaId, ['orcamentos.ver']);
  expect((await chamarRota(handlerReenviar, { metodo: 'POST', query: { id: String(ids.a) }, token: soVer })).status).toBe(403);
});

test('reenviar fora da janela de 24 h avisa na hora e não põe nada na fila', async () => {
  const { empresaId, token, ids } = await cenario();
  await enviadoComConversa(empresaId, ids.a, true, true, 30);
  const r = await chamarRota(handlerReenviar, { metodo: 'POST', query: { id: String(ids.a) }, token });
  expect(r.status).toBe(400);
  expect((r.corpo as { erro: string }).erro).toBe(MSG_FORA_DA_JANELA);
  expect(await prisma.mensagem.count({ where: { direcao: 'SAIDA' } })).toBe(0);
});
