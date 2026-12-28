import { describe, expect, test, vi } from 'vitest';
import { interpretarMensagem } from '../lib/assistente/interpretar';
import { limparBusca } from '../lib/assistente/limparBusca';

const CHAVE = 'chave-secreta-gemini';

/** Gemini falso: devolve o texto pedido e guarda os corpos enviados */
function geminiFalso(resposta: unknown, status = 200) {
  const corpos: { contents: { role: string; parts: { text: string }[] }[] }[] = [];
  const texto = typeof resposta === 'string' ? resposta : JSON.stringify(resposta);
  const fetchImpl = vi.fn(async (_url: string | URL, init: RequestInit = {}) => {
    corpos.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: texto }] } }] }), { status });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, corpos };
}
const interpretar = (falas: string[], resposta: unknown, status?: number) => interpretarMensagem(falas, { chave: CHAVE, fetchImpl: geminiFalso(resposta, status).fetchImpl });

describe('limparBusca', () => {
  test.each([
    ['Bom dia, tem cabo pp 2x1,5 aí?', 'cabo pp 2x1,5'],
    ['qual o preço do 10234?', '10234'],
    ['fita de aço', 'fita de aço'],
    ['boa tarde!', ''],
    ['', ''],
  ])('%s → "%s"', (entrada, esperado) => expect(limparBusca(entrada)).toBe(esperado));
});

describe('interpretarMensagem com IA', () => {
  test('devolve a intenção e a busca', async () => {
    expect(await interpretar(['tem cabo pp?', 'e o de 4mm?'], { intencao: 'buscar', busca: 'cabo pp 4mm' })).toEqual({ tipo: 'buscar', busca: 'cabo pp 4mm' });
    for (const tipo of ['saudacao', 'orcamento', 'atendente', 'nao_entendi']) expect(await interpretar(['x'], { intencao: tipo })).toEqual({ tipo });
  });

  test('busca vazia não é busca; busca longa é cortada em 100', async () => {
    expect(await interpretar(['x'], { intencao: 'buscar', busca: ' ' })).toEqual({ tipo: 'nao_entendi' });
    const r = await interpretar(['x'], { intencao: 'buscar', busca: 'a'.repeat(300) });
    expect(r).toEqual({ tipo: 'buscar', busca: 'a'.repeat(100) });
  });

  test('a instrução manda não misturar um produto novo com o assunto anterior', async () => {
    const g = geminiFalso({ intencao: 'saudacao' });
    await interpretarMensagem(['x'], { chave: CHAVE, fetchImpl: g.fetchImpl });
    expect(JSON.stringify(g.corpos[0])).toContain('ignore as anteriores');
  });

  test('envia só as 5 últimas falas do cliente', async () => {
    const g = geminiFalso({ intencao: 'saudacao' });
    await interpretarMensagem(['1', '2', '3', '4', '5', '6', '7'], { chave: CHAVE, fetchImpl: g.fetchImpl });
    const { contents } = g.corpos[0];
    expect(contents.every((c) => c.role === 'user')).toBe(true);
    expect(contents.flatMap((c) => c.parts.map((p) => p.text))).toEqual(['3', '4', '5', '6', '7']);
  });
});

describe('interpretarMensagem sem IA (modo simples)', () => {
  const simples = { tipo: 'buscar', busca: 'cabo pp' };
  test('sem chave não chama o Gemini', async () => {
    const g = geminiFalso({});
    expect(await interpretarMensagem(['Bom dia, tem cabo pp?'], { fetchImpl: g.fetchImpl })).toEqual(simples);
    expect(await interpretarMensagem(['oi'], { fetchImpl: g.fetchImpl })).toEqual({ tipo: 'saudacao' });
    expect(g.fetchImpl).not.toHaveBeenCalled();
  });

  test.each([
    ['quero falar com um vendedor', { tipo: 'atendente' }],
    ['Atendente, por favor!', { tipo: 'atendente' }],
    ['tem alguma pessoa aí?', { tipo: 'atendente' }],
    ['quero fazer um orçamento', { tipo: 'orcamento' }],
    ['orçamento de cabo pp', { tipo: 'buscar', busca: 'cabo pp' }],
    ['👍', { tipo: 'nao_entendi' }],
  ])('sem IA: "%s"', async (fala, esperado) => expect(await interpretarMensagem([fala], {})).toEqual(esperado));

  test('cota, resposta que não é JSON ou intenção desconhecida', async () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const falas = ['Bom dia, tem cabo pp?'];
    expect(await interpretar(falas, {}, 429)).toEqual(simples);
    expect(await interpretar(falas, 'isto não é json')).toEqual(simples);
    expect(await interpretar(falas, 'null')).toEqual(simples);
    expect(await interpretar(falas, { intencao: 'outra' })).toEqual(simples);
    expect(JSON.stringify(erro.mock.calls)).not.toContain(CHAVE);
    erro.mockRestore();
  });
});
