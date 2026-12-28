import { createHash } from 'crypto';
import { beforeEach, expect, test, vi } from 'vitest';
import { modeloInstalador } from '../lib/fluxo/modelo';
import type { Definicao } from '../lib/fluxo/tipos';
import { prisma } from '../lib/prisma';
import handlerDepartamentos from '../pages/api/departamentos';
import handlerFluxos from '../pages/api/fluxos';
import handlerFluxo from '../pages/api/fluxos/[id]';
import handlerAssistenteSimulado from '../pages/api/fluxos/assistente-simulado';
import { chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin } from './banco';

beforeEach(limparBanco);

type FluxoResposta = {
  id: number;
  nome: string;
  ativo: boolean;
  versao: number;
  publicadoEm: string | null;
  temAlteracoes: boolean;
  rascunho: Definicao;
  definicao: unknown;
};
type ItemLista = Omit<FluxoResposta, 'rascunho' | 'definicao'> & { canais: { id: number; nome: string }[] };

async function cenario() {
  const empresa = await criarEmpresaTeste();
  const { token } = await sessaoAdmin(empresa.empresaId);
  return { ...empresa, token };
}

async function criarFluxo(token: string) {
  const r = await chamarRota(handlerFluxos, { metodo: 'POST', corpo: { nome: 'Atendimento ao instalador' }, token });
  return r.corpo as FluxoResposta;
}

const publicar = (token: string, id: number) => chamarRota(handlerFluxo, { metodo: 'POST', query: { id: String(id), acao: 'publicar' }, token });
const salvar = (token: string, id: number, corpo: unknown) => chamarRota(handlerFluxo, { metodo: 'PUT', query: { id: String(id) }, corpo, token });
const listar = async (token: string) => (await chamarRota(handlerFluxos, { metodo: 'GET', token })).corpo as ItemLista[];

function trocarPasso(def: Definicao, id: string, mudanca: Record<string, unknown>): Definicao {
  return { ...def, passos: def.passos.map((p) => (p.id === id ? ({ ...p, ...mudanca } as typeof p) : p)) };
}

test('criar começa pelo modelo do instalador, sem publicar', async () => {
  const { token } = await cenario();
  const r = await chamarRota(handlerFluxos, { metodo: 'POST', corpo: { nome: 'Atendimento ao instalador' }, token });
  expect(r.status).toBe(201);
  expect(r.corpo).toMatchObject({ nome: 'Atendimento ao instalador', ativo: true, versao: 1, publicadoEm: null, temAlteracoes: true });
  expect((r.corpo as FluxoResposta).rascunho).toEqual(modeloInstalador());
  expect((await chamarRota(handlerFluxos, { metodo: 'POST', corpo: { nome: ' ' }, token })).status).toBe(400);
});

test('publicar copia o rascunho e sobe a versão; a lista mostra os canais e se há alterações', async () => {
  const { token, canalId } = await cenario();
  const { id, rascunho } = await criarFluxo(token);
  await prisma.canal.update({ where: { id: canalId }, data: { fluxoId: id } });

  const r = await publicar(token, id);
  expect(r.status).toBe(200);
  expect(r.corpo).toMatchObject({ id, versao: 2, temAlteracoes: false });
  const banco = await prisma.fluxo.findUniqueOrThrow({ where: { id } });
  expect(banco.definicao).toEqual(modeloInstalador());
  expect(banco.publicadoEm).toBeInstanceOf(Date);
  expect(await listar(token)).toEqual([expect.objectContaining({ id, versao: 2, temAlteracoes: false, canais: [{ id: canalId, nome: 'WhatsApp Teste' }] })]);

  expect((await salvar(token, id, { rascunho: trocarPasso(rascunho, 'boas_vindas', { texto: 'Oi!' }) })).status).toBe(200);
  expect((await listar(token))[0]).toMatchObject({ versao: 2, temAlteracoes: true });
  expect((await publicar(token, id)).corpo).toMatchObject({ versao: 3, temAlteracoes: false });
});

test('rascunho com problema: salva, mas a publicação é recusada com a lista de problemas', async () => {
  const { token } = await cenario();
  const { id, rascunho } = await criarFluxo(token);
  expect((await salvar(token, id, { rascunho: trocarPasso(rascunho, 'boas_vindas', { proximo: 'sumiu' }) })).status).toBe(200);

  const r = await publicar(token, id);
  expect(r.status).toBe(400);
  expect(r.corpo).toEqual({ erro: 'O fluxo tem problemas e não foi publicado.', problemas: ['"Boas-vindas": o próximo passo não existe.'] });
  expect((await prisma.fluxo.findUniqueOrThrow({ where: { id } })).publicadoEm).toBeNull();
});

test('transferência para departamento: só vale departamento da própria empresa', async () => {
  const { token, departamentoId } = await cenario();
  const outra = await cenario();
  const { id, rascunho } = await criarFluxo(token);
  const para = (departamento: number) => trocarPasso(rascunho, 'falar_vendedor', { destino: { tipo: 'departamento', departamentoId: departamento } });

  await salvar(token, id, { rascunho: para(outra.departamentoId) });
  expect((await publicar(token, id)).corpo).toMatchObject({ problemas: ['"Falar com vendedor": o departamento escolhido não existe.'] });
  await salvar(token, id, { rascunho: para(departamentoId) });
  expect((await publicar(token, id)).status).toBe(200);
});

test('nome, ativo e rascunho inválidos são recusados', async () => {
  const { token } = await cenario();
  const { id } = await criarFluxo(token);
  const muitos = Array.from({ length: 201 }, (_, i) => ({ id: `p${i}`, nome: 'x', tipo: 'encerrar', texto: 'x' }));
  for (const corpo of [{ rascunho: 'x' }, { rascunho: { inicio: 'a' } }, { rascunho: { inicio: 'a', passos: muitos } }, { nome: '' }]) {
    expect((await salvar(token, id, corpo)).status).toBe(400);
  }
  const grande = { inicio: 'a', passos: [{ id: 'a', nome: 'A', tipo: 'encerrar', texto: 'x'.repeat(210 * 1024) }] };
  expect((await salvar(token, id, { rascunho: grande })).status).toBe(400);
  expect((await salvar(token, id, { nome: 'Outro nome', ativo: false })).corpo).toMatchObject({ nome: 'Outro nome', ativo: false });
});

test('fluxo de outra empresa não aparece nem pode ser mexido', async () => {
  const { token } = await cenario();
  const outra = await cenario();
  const { id } = await criarFluxo(outra.token);
  expect(await listar(token)).toEqual([]);
  for (const metodo of ['GET', 'PUT', 'DELETE']) {
    expect((await chamarRota(handlerFluxo, { metodo, query: { id: String(id) }, corpo: { nome: 'x' }, token })).status).toBe(404);
  }
  expect((await publicar(token, id)).status).toBe(404);
});

test('excluir deixa o canal sem fluxo', async () => {
  const { token, canalId } = await cenario();
  const { id } = await criarFluxo(token);
  await prisma.canal.update({ where: { id: canalId }, data: { fluxoId: id } });
  expect((await chamarRota(handlerFluxo, { metodo: 'DELETE', query: { id: String(id) }, token })).status).toBe(200);
  expect((await prisma.canal.findUniqueOrThrow({ where: { id: canalId } })).fluxoId).toBeNull();
  expect(await prisma.fluxo.count()).toBe(0);
});

test('auditoria registra a publicação sem guardar o fluxo inteiro', async () => {
  const { token } = await cenario();
  const { id } = await criarFluxo(token);
  await publicar(token, id);
  await vi.waitFor(async () => expect(await prisma.auditoria.count({ where: { acao: 'publicar', entidade: 'fluxo' } })).toBe(1));
  const registros = await prisma.auditoria.findMany({ where: { entidade: 'fluxo' } });
  expect(registros.map((a) => a.acao).sort()).toEqual(['criar', 'publicar']);
  expect(JSON.stringify(registros.map((a) => a.dados))).not.toContain('passos');
});

/** Usuário comum (não super admin) com um perfil só com estas permissões. Devolve o token do cookie. */
async function sessaoCom(empresaId: number, permissoes: string[]) {
  const perfil = await prisma.perfil.create({ data: { empresaId, nome: permissoes.join(','), permissoes } });
  const usuario = await prisma.usuario.create({
    data: { empresaId, perfilId: perfil.id, nome: 'Usuário restrito', email: `restrito-${Date.now()}-${Math.random()}@teste.local`, senhaHash: 'x' },
  });
  const token = `sessao-restrita-${usuario.id}`;
  await prisma.sessao.create({
    data: { id: createHash('sha256').update(token).digest('hex'), usuarioId: usuario.id, empresaId, expiraEm: new Date(Date.now() + 3600000) },
  });
  return token;
}

test('quem configura canais pode listar os fluxos (para escolher no canal), mas não abri-los', async () => {
  const { empresaId, token } = await cenario();
  const { id } = await criarFluxo(token);
  const tokenCanais = await sessaoCom(empresaId, ['config.canais']);
  expect((await listar(tokenCanais)).map((f) => f.id)).toEqual([id]);
  expect((await chamarRota(handlerFluxo, { metodo: 'GET', query: { id: String(id) }, token: tokenCanais })).status).toBe(403);
  expect((await chamarRota(handlerFluxos, { metodo: 'POST', corpo: { nome: 'x' }, token: tokenCanais })).status).toBe(403);
});

test('quem edita fluxos lista os departamentos (destino das transferências)', async () => {
  const { empresaId } = await cenario();
  const tokenFluxos = await sessaoCom(empresaId, ['config.fluxos']);
  const r = await chamarRota(handlerDepartamentos, { metodo: 'GET', token: tokenFluxos });
  expect(r.status).toBe(200);
  expect((r.corpo as { nome: string }[]).map((d) => d.nome)).toEqual(['Vendas']);
});

test('assistente no simulador: devolve o que foi entendido e recusa entrada inválida', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  const { token, empresaId } = await cenario();
  const pedir = (falas: unknown, t = token) => chamarRota(handlerAssistenteSimulado, { metodo: 'POST', corpo: { falas }, token: t });
  expect(await pedir(['tem cabo pp?'])).toMatchObject({ status: 200, corpo: { tipo: 'buscar', busca: 'cabo pp' } });
  for (const falas of [[], ['1', '2', '3', '4', '5', '6'], ['ok', 3], ['  '], ['x'.repeat(501)], 'cabo', undefined]) {
    expect(await pedir(falas)).toMatchObject({ status: 400, corpo: { erro: 'Mensagem inválida.' } });
  }
  expect((await pedir(['cabo'], await sessaoCom(empresaId, ['atendimento.ver']))).status).toBe(403);
  vi.unstubAllEnvs();
});
