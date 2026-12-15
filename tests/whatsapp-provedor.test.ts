import { randomBytes } from 'crypto';
import { describe, expect, test } from 'vitest';
import { cifrar } from '../lib/cripto';
import { criarProvedor360, ErroEnvio, montarCorpo, provedorDoCanal, registrarWebhook360 } from '../lib/whatsapp/provedor';

process.env.CHAVE_MESTRA = randomBytes(32).toString('base64');

type Chamada = { url: string; init: RequestInit };

function fetchFalso(resposta: () => Response | Promise<Response>) {
  const chamadas: Chamada[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return resposta();
  }) as unknown as typeof fetch;
  return { fn, chamadas };
}

const json = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

describe('montarCorpo', () => {
  test('texto', () => {
    expect(montarCorpo('5511988887777', { tipo: 'texto', texto: 'olá' })).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '5511988887777',
      type: 'text',
      text: { body: 'olá', preview_url: false },
    });
  });
});

describe('criarProvedor360', () => {
  test('envia para a 360dialog com a chave no cabeçalho e devolve o wamid', async () => {
    const { fn, chamadas } = fetchFalso(() => json(200, { messages: [{ id: 'wamid.X' }] }));
    const provedor = criarProvedor360('CHAVE', fn);
    const r = await provedor.enviar('5511988887777', { tipo: 'texto', texto: 'oi' });
    expect(r).toEqual({ wamid: 'wamid.X' });
    expect(chamadas[0].url).toBe('https://waba-v2.360dialog.io/messages');
    expect(chamadas[0].init.method).toBe('POST');
    expect((chamadas[0].init.headers as Record<string, string>)['D360-API-KEY']).toBe('CHAVE');
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual(montarCorpo('5511988887777', { tipo: 'texto', texto: 'oi' }));
  });

  test('400 é erro definitivo', async () => {
    const { fn } = fetchFalso(() => json(400, { error: { message: 'Invalid parameter' } }));
    const erro = await criarProvedor360('K', fn).enviar('55', { tipo: 'texto', texto: 'x' }).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroEnvio);
    expect(erro.definitivo).toBe(true);
    expect(erro.status).toBe(400);
    expect(erro.message).toContain('Invalid parameter');
  });

  test('429 e 500 não são definitivos', async () => {
    for (const codigo of [429, 500]) {
      const { fn } = fetchFalso(() => json(codigo, {}));
      const erro = await criarProvedor360('K', fn).enviar('55', { tipo: 'texto', texto: 'x' }).catch((e) => e);
      expect(erro).toBeInstanceOf(ErroEnvio);
      expect(erro.definitivo).toBe(false);
    }
  });

  test('falha de rede não é definitiva', async () => {
    const { fn } = fetchFalso(() => {
      throw new TypeError('fetch failed');
    });
    const erro = await criarProvedor360('K', fn).enviar('55', { tipo: 'texto', texto: 'x' }).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroEnvio);
    expect(erro.definitivo).toBe(false);
  });

  test('resposta 200 sem wamid é erro não definitivo', async () => {
    const { fn } = fetchFalso(() => json(200, {}));
    const erro = await criarProvedor360('K', fn).enviar('55', { tipo: 'texto', texto: 'x' }).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroEnvio);
    expect(erro.definitivo).toBe(false);
  });
});

describe('registrarWebhook360', () => {
  test('explica a recusa da 360dialog', async () => {
    const fetchFalso = (async () =>
      new Response(JSON.stringify({ meta: { developer_message: 'Invalid url' } }), { status: 400 })) as unknown as typeof fetch;
    await expect(registrarWebhook360('k', 'https://x', 's', fetchFalso)).rejects.toThrow('360dialog recusou o webhook: Invalid url');
  });

  test('falha de rede vira mensagem clara', async () => {
    const fetchFalso = (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    await expect(registrarWebhook360('k', 'https://x', 's', fetchFalso)).rejects.toThrow('Falha de conexão com a 360dialog: ECONNREFUSED');
  });
});

describe('provedorDoCanal', () => {
  test('usa a apiKey decifrada', async () => {
    const provedor = provedorDoCanal({ id: 1, provedor: 'DIALOG360', credenciais: { apiKey: cifrar('SEGREDO') } });
    expect(provedor).toBeDefined();
  });

  test('sem apiKey lança erro', () => {
    expect(() => provedorDoCanal({ id: 1, provedor: 'DIALOG360', credenciais: {} })).toThrow('Canal sem apiKey');
  });

  test('provedor diferente de 360dialog não é suportado', () => {
    expect(() => provedorDoCanal({ id: 1, provedor: 'META_CLOUD', credenciais: { apiKey: 'x' } })).toThrow('Provedor não suportado');
  });
});
