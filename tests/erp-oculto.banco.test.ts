import { beforeEach, expect, test } from 'vitest';
import { cifrar } from '../lib/cripto';
import { prisma } from '../lib/prisma';
import handlerErp from '../pages/api/integracoes/erp/index';
import handlerTestar from '../pages/api/integracoes/erp/testar';
import { chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin, sessaoCom } from './banco';

beforeEach(limparBanco);

const NEGADO = 'O Sankhya recusou a leitura de Produto: Acesso negado ao serviço: CRUDServiceProvider.loadRecords para o usuario: 383 - API.ESTOQUE  - Atributo: Produto';

async function cenario() {
  const { empresaId } = await criarEmpresaTeste();
  await prisma.integracaoErp.create({
    data: {
      empresaId,
      tipo: 'REST',
      ativo: true,
      config: { rest: { url: 'http://127.0.0.1:9/produtos?q={busca}', caminhoLista: 'itens', campos: { codigo: 'c', nome: 'n', unidade: 'u', estoque: 'e' } }, sankhya: { sql: 'SELECT SEGREDO_DO_SQL {busca}' } },
      credenciais: { token: cifrar('x') },
      ultimoErro: NEGADO,
    },
  });
  const admin = (await sessaoAdmin(empresaId)).token;
  const comum = await sessaoCom(empresaId, ['integracoes.gerenciar']);
  return { empresaId, admin, comum };
}

test('usuário comum recebe só o status, com o erro traduzido', async () => {
  const { comum } = await cenario();
  const r = await chamarRota(handlerErp, { metodo: 'GET', token: comum });
  expect(r.status).toBe(200);
  const corpo = r.corpo as Record<string, unknown>;
  expect(corpo.completa).toBe(false);
  expect(corpo).not.toHaveProperty('config');
  expect(corpo).not.toHaveProperty('credenciaisPreenchidas');
  expect(corpo).not.toHaveProperty('ultimoErro');
  expect(JSON.stringify(corpo)).not.toContain('SEGREDO_DO_SQL');
  expect(corpo.ultimoErroAmigavel).toBe('O usuário da API no Sankhya (API.ESTOQUE) não tem permissão para ler Produto. Peça ao TI do Sankhya para liberar.');
  expect(corpo.ativo).toBe(true);
  expect(corpo.tipo).toBe('REST');
});

test('super admin recebe a configuração completa', async () => {
  const { admin } = await cenario();
  const r = await chamarRota(handlerErp, { metodo: 'GET', token: admin });
  const corpo = r.corpo as { completa: boolean; config: { sankhya: { sql: string } }; ultimoErro: string; ultimoErroAmigavel: string };
  expect(corpo.completa).toBe(true);
  expect(corpo.config.sankhya.sql).toContain('SEGREDO_DO_SQL');
  expect(corpo.ultimoErro).toBe(NEGADO);
  expect(corpo.ultimoErroAmigavel).toContain('API.ESTOQUE');
});

test('usuário comum não altera a conexão', async () => {
  const { empresaId, comum } = await cenario();
  const antes = await prisma.integracaoErp.findUniqueOrThrow({ where: { empresaId } });
  const r = await chamarRota(handlerErp, { metodo: 'PUT', token: comum, corpo: { tipo: 'REST', ativo: false, config: {}, credenciais: { token: 'novo' } } });
  expect(r.status).toBe(403);
  const depois = await prisma.integracaoErp.findUniqueOrThrow({ where: { empresaId } });
  expect(depois.atualizadoEm).toEqual(antes.atualizadoEm);
  expect(depois.ativo).toBe(true);
});

test('usuário comum não testa configuração da tela', async () => {
  const { comum } = await cenario();
  const r = await chamarRota(handlerTestar, { metodo: 'POST', token: comum, corpo: { tipo: 'REST', config: { rest: { url: 'http://exemplo.local/{busca}' } }, busca: 'x' } });
  expect(r.status).toBe(403);
});

test('usuário comum testa a configuração gravada', async () => {
  const { comum } = await cenario();
  const r = await chamarRota(handlerTestar, { metodo: 'POST', token: comum, corpo: { salvo: true, busca: 'cabo' } });
  expect(r.status).not.toBe(403);
});

test('teste da configuração gravada sem integração', async () => {
  const { empresaId } = await criarEmpresaTeste();
  const comum = await sessaoCom(empresaId, ['integracoes.gerenciar']);
  const r = await chamarRota(handlerTestar, { metodo: 'POST', token: comum, corpo: { salvo: true } });
  expect(r.status).toBe(400);
  expect((r.corpo as { erro: string }).erro).toBe('Integração ERP ainda não configurada.');
});

test('usuário comum não recebe a resposta crua do ERP', async () => {
  const { empresaId, comum } = await cenario();
  const http = await import('http');
  const servidor = http.createServer((_q, r) => r.end(JSON.stringify({ itens: [{ c: '1', n: 'Cabo', u: 'M', e: 3, segredoInterno: 'X' }] })));
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  const porta = (servidor.address() as { port: number }).port;
  await prisma.integracaoErp.update({
    where: { empresaId },
    data: { config: { rest: { url: `http://127.0.0.1:${porta}/p?q={busca}`, caminhoLista: 'itens', campos: { codigo: 'c', nome: 'n', unidade: 'u', estoque: 'e' } } } },
  });
  try {
    const r = await chamarRota(handlerTestar, { metodo: 'POST', token: comum, corpo: { salvo: true, busca: 'cabo' } });
    expect(r.status).toBe(200);
    expect((r.corpo as { produtos: unknown[] }).produtos).toHaveLength(1);
    expect(r.corpo).not.toHaveProperty('amostra');
  } finally {
    servidor.close();
  }
});
