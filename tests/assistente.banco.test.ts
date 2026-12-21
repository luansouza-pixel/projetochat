import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { permitirPedido } from '../lib/assistente/limite';
import handlerAssistente from '../pages/api/assistente';
import { chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin, sessaoCom } from './banco';

beforeEach(async () => {
  await limparBanco();
  vi.stubEnv('GEMINI_API_KEY', '');
});
afterEach(() => vi.unstubAllEnvs());

const pedir = (token: string, historico: unknown) => chamarRota(handlerAssistente, { metodo: 'POST', token, corpo: { historico } });

test('sem Gemini e sem integração ligada responde no modo simples com o motivo', async () => {
  const { empresaId } = await criarEmpresaTeste();
  const { token } = await sessaoAdmin(empresaId);
  const r = await pedir(token, [{ papel: 'usuario', texto: 'cabo pp' }]);
  expect(r.status).toBe(200);
  expect(r.corpo).toMatchObject({ modo: 'simples', produtos: [], texto: 'A integração com o ERP não está ligada (Configurações → Integração ERP).' });
});

test('mensagem longa, vazia ou histórico inválido é 400', async () => {
  const { empresaId } = await criarEmpresaTeste();
  const { token } = await sessaoAdmin(empresaId);
  const longa = await pedir(token, [{ papel: 'usuario', texto: 'x'.repeat(501) }]);
  expect(longa.status).toBe(400);
  expect((longa.corpo as { erro: string }).erro).toBe('Mensagem muito longa (máx. 500 caracteres).');
  for (const historico of [[], [{ papel: 'usuario', texto: '   ' }], [{ papel: 'usuario', texto: 'oi' }, { papel: 'assistente', texto: 'olá' }], [{ papel: 'robo', texto: 'oi' }], 'oi', Array(31).fill({ papel: 'usuario', texto: 'a' })]) {
    const r = await pedir(token, historico);
    expect(r.status).toBe(400);
    expect((r.corpo as { erro: string }).erro).toBe('Mensagem inválida.');
  }
});

test('sem permissão de ver produtos é 403', async () => {
  const { empresaId } = await criarEmpresaTeste();
  const token = await sessaoCom(empresaId, ['atendimento.ver']);
  expect((await pedir(token, [{ papel: 'usuario', texto: 'cabo' }])).status).toBe(403);
});

test('limite de 20 perguntas por minuto por usuário', () => {
  const t0 = 1_000_000;
  for (let i = 0; i < 20; i++) expect(permitirPedido(7, t0 + i)).toBe(true);
  expect(permitirPedido(7, t0 + 30_000)).toBe(false);
  expect(permitirPedido(8, t0 + 30_000)).toBe(true);
  expect(permitirPedido(7, t0 + 60_001)).toBe(true);
});
