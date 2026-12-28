import { describe, expect, test, vi } from 'vitest';
import { responderAssistente, type Consulta, type MensagemAssistente } from '../lib/assistente/assistente';
import { chamarGemini, ErroGemini } from '../lib/assistente/gemini';
import { ErroErp, type ProdutoErp, type TabelaPreco } from '../lib/erp/tipos';

const CHAVE = 'chave-secreta-gemini';
const TABELAS: TabelaPreco[] = [{ codigo: 'PSD', nome: 'Preço PSD' }];
const CABO: ProdutoErp = { codigo: '10234', nome: 'CABO PP 2X1,5', unidade: 'M', estoque: 120, precos: { PSD: 4.5 }, estoquePorFilial: [] };

const json = (dados: unknown, status = 200) => new Response(JSON.stringify(dados), { status, headers: { 'Content-Type': 'application/json' } });
const chamada = (busca: string) => json({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'buscar_produtos', args: { busca } } }] } }] });
const texto = (t: string) => json({ candidates: [{ content: { role: 'model', parts: [{ text: t }] } }] });

/** fetch falso que devolve as respostas na ordem e guarda os corpos enviados */
function geminiFalso(...respostas: (Response | Error)[]) {
  const corpos: Record<string, unknown>[] = [];
  const urls: string[] = [];
  const headers: Record<string, string>[] = [];
  const fetchImpl = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
    urls.push(String(url));
    headers.push(init.headers as Record<string, string>);
    corpos.push(JSON.parse(String(init.body)));
    const r = respostas.shift();
    if (!r) throw new Error('sem resposta programada');
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  return { fetchImpl, corpos, urls, headers };
}

const usuario = (t: string): MensagemAssistente => ({ papel: 'usuario', texto: t });

describe('responderAssistente', () => {
  test('usa a ferramenta de busca e responde com o texto do modelo', async () => {
    const g = geminiFalso(chamada('cabo pp'), texto('Temos o CABO PP 2X1,5: 120 m, R$ 4,50.'));
    const consultar = vi.fn(async () => ({ produtos: [CABO], tabelas: TABELAS }));
    const r = await responderAssistente([usuario('tem cabo pp?')], { consultar, chave: CHAVE, modelo: 'gemini-2.5-flash', fetchImpl: g.fetchImpl });
    expect(consultar).toHaveBeenCalledWith('cabo pp');
    expect(r).toEqual({ texto: 'Temos o CABO PP 2X1,5: 120 m, R$ 4,50.', produtos: [CABO], tabelas: TABELAS, modo: 'ia' });
    expect(g.urls[0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    expect(g.headers[0]['x-goog-api-key']).toBe(CHAVE);
    const segundo = g.corpos[1] as { contents: { role: string; parts: { functionResponse?: { name: string; response: { produtos: { codigo: string }[] } } }[] }[] };
    const resposta = segundo.contents.at(-1)!;
    expect(resposta.role).toBe('user');
    expect(resposta.parts[0].functionResponse?.name).toBe('buscar_produtos');
    expect(resposta.parts[0].functionResponse?.response.produtos[0].codigo).toBe('10234');
    expect(segundo.contents).toHaveLength(3);
  });

  test('Gemini com cota esgotada cai no modo simples', async () => {
    const g = geminiFalso(json({ error: { message: 'quota' } }, 429));
    const consultar = vi.fn(async () => ({ produtos: [CABO], tabelas: TABELAS }));
    const r = await responderAssistente([usuario('  cabo pp ')], { consultar, chave: CHAVE, fetchImpl: g.fetchImpl });
    expect(consultar).toHaveBeenCalledWith('cabo pp');
    expect(r.modo).toBe('simples');
    expect(r.texto).toBe('Encontrei 1 produto(s) para "cabo pp". (modo simples: IA indisponível)');
    expect(r.produtos).toEqual([CABO]);
  });

  test('modo simples sem resultado sugere outro termo', async () => {
    const r = await responderAssistente([usuario('xyz')], { consultar: async () => ({ produtos: [], tabelas: TABELAS }) });
    expect(r.texto).toBe('Não encontrei produtos para "xyz". Tente o código ou outra parte do nome. (modo simples: IA indisponível)');
  });

  test('sem chave não chama o Gemini', async () => {
    const g = geminiFalso();
    const r = await responderAssistente([usuario('cabo')], { consultar: async () => ({ produtos: [CABO], tabelas: TABELAS }), fetchImpl: g.fetchImpl });
    expect(g.fetchImpl).not.toHaveBeenCalled();
    expect(r.modo).toBe('simples');
  });

  test('no máximo 3 buscas por pergunta; depois o modo simples', async () => {
    const g = geminiFalso(chamada('a'), chamada('b'), chamada('c'), chamada('d'));
    const consultar = vi.fn<Consulta>(async () => ({ produtos: [CABO], tabelas: TABELAS }));
    const r = await responderAssistente([usuario('cabo')], { consultar, chave: CHAVE, fetchImpl: g.fetchImpl });
    expect(consultar.mock.calls.map((c) => c[0])).toEqual(['a', 'b', 'c', 'cabo']);
    expect(r.modo).toBe('simples');
  });

  test('resposta vazia do modelo cai no modo simples', async () => {
    const g = geminiFalso(json({ candidates: [{ content: { role: 'model', parts: [{ text: '  ' }] } }] }));
    const r = await responderAssistente([usuario('cabo')], { consultar: async () => ({ produtos: [], tabelas: TABELAS }), chave: CHAVE, fetchImpl: g.fetchImpl });
    expect(r.modo).toBe('simples');
  });

  test('erro do ERP vira mensagem simples, sem modo simples', async () => {
    const g = geminiFalso(chamada('cabo'));
    const consultar = async () => {
      throw new ErroErp('O Sankhya recusou a leitura de Produto: Acesso negado ao serviço: CRUDServiceProvider.loadRecords para o usuario: 383 - API.ESTOQUE  - Atributo: Produto');
    };
    const r = await responderAssistente([usuario('cabo')], { consultar, chave: CHAVE, fetchImpl: g.fetchImpl });
    expect(r).toEqual({
      texto: 'O usuário da API no Sankhya (API.ESTOQUE) não tem permissão para ler Produto. Peça ao TI do Sankhya para liberar.',
      produtos: [],
      tabelas: [],
      modo: 'ia',
    });
  });

  test('envia só as 10 últimas mensagens, com os papéis do Gemini', async () => {
    const g = geminiFalso(texto('ok'));
    const historico: MensagemAssistente[] = Array.from({ length: 15 }, (_, i) => ({ papel: i % 2 === 0 ? 'usuario' : 'assistente', texto: `m${i}` }));
    await responderAssistente(historico, { consultar: async () => ({ produtos: [], tabelas: [] }), chave: CHAVE, fetchImpl: g.fetchImpl });
    const contents = (g.corpos[0] as { contents: { role: string; parts: { text: string }[] }[] }).contents;
    expect(contents).toHaveLength(10);
    expect(contents[0]).toEqual({ role: 'model', parts: [{ text: 'm5' }] });
    expect(contents[9]).toEqual({ role: 'user', parts: [{ text: 'm14' }] });
  });

  test('a chave não aparece em erros', async () => {
    const g = geminiFalso(new Error(`falhou em https://x?key=${CHAVE}`));
    const r = await responderAssistente([usuario('cabo')], { consultar: async () => ({ produtos: [], tabelas: [] }), chave: CHAVE, fetchImpl: g.fetchImpl });
    expect(JSON.stringify(r)).not.toContain(CHAVE);
  });
});

describe('chamarGemini', () => {
  test('erro HTTP vira ErroGemini sem a chave', async () => {
    const g = geminiFalso(json({ error: { message: `chave ${CHAVE} inválida` } }, 400));
    const erro = await chamarGemini({}, { chave: CHAVE, modelo: 'm', fetchImpl: g.fetchImpl }).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroGemini);
    expect(erro.status).toBe(400);
    expect(erro.message).not.toContain(CHAVE);
  });
});

describe('historicoParaEnvio', () => {
  test('manda só as 10 últimas mensagens, sem os avisos de erro da tela', async () => {
    const { historicoParaEnvio } = await import('../lib/assistente/historico');
    const baloes = Array.from({ length: 40 }, (_, i) => ({ papel: (i % 2 === 0 ? 'usuario' : 'assistente') as 'usuario' | 'assistente', texto: `m${i}`, aviso: i === 37 }));
    baloes.push({ papel: 'usuario', texto: 'última', aviso: false });
    const h = historicoParaEnvio(baloes);
    expect(h).toHaveLength(10);
    expect(h.at(-1)).toEqual({ papel: 'usuario', texto: 'última' });
    expect(h.some((m) => m.texto === 'm37')).toBe(false);
  });
});

test('lista parcial: o modelo recebe o total e o modo simples diz quantos ficaram de fora', async () => {
  const consultar = async () => ({ produtos: [CABO], tabelas: TABELAS, total: 973 });
  const g = geminiFalso(chamada('cabo'), texto('Há muitos cabos.'));
  await responderAssistente([usuario('cabo')], { consultar, chave: CHAVE, fetchImpl: g.fetchImpl });
  expect(JSON.stringify(g.corpos[1])).toContain('"totalEncontrado":973');
  const r = await responderAssistente([usuario('cabo')], { consultar });
  expect(r.texto).toBe('Encontrei 973 produto(s) para "cabo"; mostrando 1, com saldo primeiro. (modo simples: IA indisponível)');
});
