import { createHash } from 'crypto';
import { beforeEach, expect, test } from 'vitest';
import { prisma } from '../lib/prisma';
import handlerOrcamento from '../pages/api/orcamentos/[id]';
import handlerOrcamentos from '../pages/api/orcamentos/index';
import { autorizarNumero, chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin } from './banco';

beforeEach(limparBanco);

type Lista = { itens: { id: number; nunota: number | null; status: string; teste: boolean; instalador: string | null; clienteNome: string | null; totalNota: number | null }[]; total: number };

/** Usuário comum com estas permissões; filiais = null → todas */
async function sessaoCom(empresaId: number, permissoes: string[], filiais: number[] | null = null) {
  const perfil = await prisma.perfil.create({ data: { empresaId, nome: `p-${Math.random()}`, permissoes } });
  const usuario = await prisma.usuario.create({
    data: {
      empresaId,
      perfilId: perfil.id,
      nome: 'Vendedor',
      email: `u-${Math.random()}@teste.local`,
      senhaHash: 'x',
      todasFiliais: filiais === null,
      filiais: { create: (filiais ?? []).map((filialId) => ({ filialId })) },
    },
  });
  const token = `sessao-${usuario.id}-${Math.random()}`;
  await prisma.sessao.create({ data: { id: createHash('sha256').update(token).digest('hex'), usuarioId: usuario.id, empresaId, expiraEm: new Date(Date.now() + 3600000) } });
  return token;
}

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
