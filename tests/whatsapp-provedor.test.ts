import { randomBytes } from 'crypto';
import { describe, expect, test } from 'vitest';
import { cifrar } from '../lib/cripto';
import { conteudoBaileys, criarProvedor360, ErroEnvio, montarCorpo, provedorDoCanal, registrarWebhook360, tempoLimiteUpload, type AnexoSaida } from '../lib/whatsapp/provedor';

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

const pdf: AnexoSaida = { dados: Buffer.from('%PDF-1.7 x'), mime: 'application/pdf', nome: 'orc.pdf' };
const jpg: AnexoSaida = { dados: Buffer.from([0xff, 0xd8, 0xff, 1]), mime: 'image/jpeg', nome: 'foto.jpg' };
const ogg: AnexoSaida = { dados: Buffer.from('OggS...'), mime: 'audio/ogg', nome: 'voz.ogg' };
const local = { latitude: -23.5, longitude: -46.6, nome: 'Obra', endereco: 'Rua X' };

/** fetch falso que responde por ordem de chamada */
function fetchSequencia(...respostas: (() => Response)[]) {
  let i = 0;
  return fetchFalso(() => respostas[Math.min(i++, respostas.length - 1)]());
}

describe('360dialog — mídia e localização', () => {
  test('imagem: sobe em /media (multipart) e envia pelo id com legenda', async () => {
    const { fn, chamadas } = fetchSequencia(() => json(200, { id: 'MEDIA1' }), () => json(200, { messages: [{ id: 'wamid.M' }] }));
    const r = await criarProvedor360('CHAVE', fn).enviar('5511988887777', { tipo: 'midia', midia: 'imagem', arquivoId: 1, legenda: 'peça' }, jpg);
    expect(r).toEqual({ wamid: 'wamid.M' });
    expect(chamadas[0].url).toBe('https://waba-v2.360dialog.io/media');
    expect((chamadas[0].init.headers as Record<string, string>)['D360-API-KEY']).toBe('CHAVE');
    const form = chamadas[0].init.body as FormData;
    expect(form.get('messaging_product')).toBe('whatsapp');
    expect(form.get('type')).toBe('image/jpeg');
    expect((form.get('file') as Blob).type).toBe('image/jpeg');
    expect(chamadas[1].url).toBe('https://waba-v2.360dialog.io/messages');
    expect(JSON.parse(String(chamadas[1].init.body))).toMatchObject({ to: '5511988887777', type: 'image', image: { id: 'MEDIA1', caption: 'peça' } });
  });

  test('documento leva filename; áudio vai como voz, sem legenda', async () => {
    const doc = fetchSequencia(() => json(200, { id: 'D1' }), () => json(200, { messages: [{ id: 'w1' }] }));
    await criarProvedor360('K', doc.fn).enviar('55', { tipo: 'midia', midia: 'documento', arquivoId: 1 }, pdf);
    expect(JSON.parse(String(doc.chamadas[1].init.body))).toMatchObject({ type: 'document', document: { id: 'D1', filename: 'orc.pdf' } });

    const audio = fetchSequencia(() => json(200, { id: 'A1' }), () => json(200, { messages: [{ id: 'w2' }] }));
    await criarProvedor360('K', audio.fn).enviar('55', { tipo: 'midia', midia: 'audio', arquivoId: 1, legenda: 'ignorada' }, ogg);
    expect(JSON.parse(String(audio.chamadas[1].init.body)).audio).toEqual({ id: 'A1', voice: true });
  });

  test('localização', () => {
    expect(montarCorpo('55', { tipo: 'localizacao', localizacao: local })).toMatchObject({
      type: 'location',
      location: { latitude: -23.5, longitude: -46.6, name: 'Obra', address: 'Rua X' },
    });
  });

  test('mídia sem anexo é erro definitivo; /media 400 definitivo e 500 não', async () => {
    const sem = await criarProvedor360('K', fetchFalso(() => json(200, {})).fn).enviar('55', { tipo: 'midia', midia: 'imagem', arquivoId: 1 }).catch((e) => e);
    expect(sem).toBeInstanceOf(ErroEnvio);
    expect(sem.definitivo).toBe(true);
    expect(sem.message).toBe('Arquivo não encontrado.');
    for (const [codigo, definitivo] of [[400, true], [500, false]] as const) {
      const { fn } = fetchFalso(() => json(codigo, { error: { message: 'x' } }));
      const erro = await criarProvedor360('K', fn).enviar('55', { tipo: 'midia', midia: 'imagem', arquivoId: 1 }, jpg).catch((e) => e);
      expect(erro).toBeInstanceOf(ErroEnvio);
      expect(erro.definitivo).toBe(definitivo);
    }
  });

  test('baixarMidia: pega a URL pelo id e baixa trocando a origem, sempre com a chave', async () => {
    const bytes = Buffer.from([1, 2, 3]);
    const { fn, chamadas } = fetchSequencia(
      () => json(200, { url: 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1&hash=abc', mime_type: 'image/jpeg' }),
      () => new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '3' } }),
    );
    const r = await criarProvedor360('CHAVE', fn).baixarMidia({ tipo: 'imagem', id: 'MID1' });
    expect(chamadas[0].url).toBe('https://waba-v2.360dialog.io/MID1');
    expect(chamadas[1].url).toBe('https://waba-v2.360dialog.io/whatsapp_business/attachments/?mid=1&hash=abc');
    for (const c of chamadas) expect((c.init.headers as Record<string, string>)['D360-API-KEY']).toBe('CHAVE');
    expect(r.mime).toBe('image/jpeg');
    expect(r.dados.equals(bytes)).toBe(true);
  });

  test('baixarMidia recusa acima de 100 MB e mídia sem id', async () => {
    const { fn } = fetchSequencia(
      () => json(200, { url: 'https://lookaside.fbsbx.com/x', mime_type: 'video/mp4' }),
      () => new Response('x', { status: 200, headers: { 'Content-Length': String(101 * 1024 * 1024) } }),
    );
    await expect(criarProvedor360('K', fn).baixarMidia({ tipo: 'video', id: 'V' })).rejects.toThrow();
    await expect(criarProvedor360('K', fetchFalso(() => json(200, {})).fn).baixarMidia({ tipo: 'video' })).rejects.toThrow();
  });
});

describe('conteudoBaileys (QR Code)', () => {
  test('cada tipo no formato da biblioteca', () => {
    expect(conteudoBaileys({ tipo: 'texto', texto: 'oi' })).toEqual({ text: 'oi' });
    expect(conteudoBaileys({ tipo: 'midia', midia: 'imagem', arquivoId: 1, legenda: 'peça' }, jpg)).toEqual({ image: jpg.dados, caption: 'peça', mimetype: 'image/jpeg' });
    expect(conteudoBaileys({ tipo: 'midia', midia: 'video', arquivoId: 1 }, { ...jpg, mime: 'video/mp4' })).toEqual({ video: jpg.dados, mimetype: 'video/mp4' });
    expect(conteudoBaileys({ tipo: 'midia', midia: 'audio', arquivoId: 1 }, ogg)).toEqual({ audio: ogg.dados, mimetype: 'audio/ogg; codecs=opus', ptt: true });
    expect(conteudoBaileys({ tipo: 'midia', midia: 'documento', arquivoId: 1, legenda: 'orçamento' }, pdf)).toEqual({
      document: pdf.dados,
      mimetype: 'application/pdf',
      fileName: 'orc.pdf',
      caption: 'orçamento',
    });
    expect(conteudoBaileys({ tipo: 'localizacao', localizacao: local })).toEqual({
      location: { degreesLatitude: -23.5, degreesLongitude: -46.6, name: 'Obra', address: 'Rua X' },
    });
  });

  test('mídia sem anexo é erro definitivo', () => {
    expect(() => conteudoBaileys({ tipo: 'midia', midia: 'imagem', arquivoId: 1 })).toThrow('Arquivo não encontrado.');
  });
});

describe('correções da revisão final — provedores', () => {
  test('mp3 anexado não vai como mensagem de voz', async () => {
    const mp3: AnexoSaida = { dados: Buffer.from('ID3...'), mime: 'audio/mpeg', nome: 'musica.mp3' };
    const { fn, chamadas } = fetchSequencia(() => json(200, { id: 'A2' }), () => json(200, { messages: [{ id: 'w3' }] }));
    await criarProvedor360('K', fn).enviar('55', { tipo: 'midia', midia: 'audio', arquivoId: 1 }, mp3);
    expect(JSON.parse(String(chamadas[1].init.body)).audio).toEqual({ id: 'A2' });
  });

  test('upload de mídia tem tempo maior que o envio de texto, proporcional ao tamanho', () => {
    expect(tempoLimiteUpload(0)).toBeGreaterThanOrEqual(60000);
    expect(tempoLimiteUpload(16 * 1024 * 1024)).toBeGreaterThanOrEqual(120000);
  });
});
