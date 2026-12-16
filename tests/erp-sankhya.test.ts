import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consultarSankhya, esquecerSessoesSankhya } from '../lib/erp/sankhya';
import { configPadrao, ErroErp, type ConfigErp, type CredenciaisErp } from '../lib/erp/tipos';

// Sankhya falso: cada chamada é registrada (url, cabeçalhos, corpo) e respondida pela função do teste.
type Chamada = { url: string; cabecalhos: Headers; corpo: string };
let chamadas: Chamada[] = [];

function sankhyaFalso(responder: (c: Chamada, n: number) => { status?: number; json: unknown }) {
  chamadas = [];
  vi.stubGlobal('fetch', async (url: URL | string, init: RequestInit = {}) => {
    const c: Chamada = { url: String(url), cabecalhos: new Headers(init.headers), corpo: String(init.body ?? '') };
    chamadas.push(c);
    const r = responder(c, chamadas.length);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
}

const CONSULTA_OK = {
  status: '1',
  responseBody: { fieldsMetadata: [{ name: 'CODIGO' }, { name: 'NOME' }, { name: 'UNIDADE' }, { name: 'ESTOQUE' }], rows: [[10234, 'Cabo 2,5mm', 'RL', 42]] },
};

const cred: CredenciaisErp = { token: 'xtoken-secreto', clientId: 'cid', clientSecret: 'segredo-do-cliente' };

function configOauth(): ConfigErp {
  const c = configPadrao();
  c.sankhya.modo = 'oauth';
  return c;
}

const ehLogin = (c: Chamada) => c.url === 'https://api.sankhya.com.br/authenticate';

beforeEach(() => esquecerSessoesSankhya(1));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('login OAuth do Sankhya (formato da collection)', () => {
  it('entra com Basic + X-Token e consulta com Bearer + X-Token', async () => {
    sankhyaFalso((c) => (ehLogin(c) ? { json: { access_token: 'AT1', expires_in: 300 } } : { json: CONSULTA_OK }));

    const r = await consultarSankhya(1, configOauth(), cred, 'cabo');

    expect(r.produtos.map((p) => p.codigo)).toEqual(['10234']);
    const [login, consulta] = chamadas;
    expect(login.url).toBe('https://api.sankhya.com.br/authenticate');
    expect(login.cabecalhos.get('authorization')).toBe(`Basic ${Buffer.from('cid:segredo-do-cliente').toString('base64')}`);
    expect(login.cabecalhos.get('x-token')).toBe('xtoken-secreto');
    expect(login.cabecalhos.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(login.corpo).toBe('grant_type=client_credentials');
    expect(consulta.url).toContain('https://api.sankhya.com.br/gateway/v1/mge/service.sbr?serviceName=DbExplorerSP.executeQuery');
    expect(consulta.cabecalhos.get('authorization')).toBe('Bearer AT1');
    expect(consulta.cabecalhos.get('x-token')).toBe('xtoken-secreto');
  });

  it('Basic recusado: tenta uma vez com client_id/client_secret no corpo e segue', async () => {
    sankhyaFalso((c, n) => {
      if (ehLogin(c) && n === 1) return { status: 401, json: { error: 'invalid_client' } };
      if (ehLogin(c)) return { json: { access_token: 'AT2', expires_in: 300 } };
      return { json: CONSULTA_OK };
    });

    await consultarSankhya(1, configOauth(), cred, 'cabo');

    expect(chamadas).toHaveLength(3);
    const corpo = new URLSearchParams(chamadas[1].corpo);
    expect(corpo.get('grant_type')).toBe('client_credentials');
    expect(corpo.get('client_id')).toBe('cid');
    expect(corpo.get('client_secret')).toBe('segredo-do-cliente');
    expect(chamadas[1].cabecalhos.get('authorization')).toBeNull();
    expect(chamadas[1].cabecalhos.get('x-token')).toBe('xtoken-secreto');
    expect(chamadas[2].cabecalhos.get('authorization')).toBe('Bearer AT2');
  });

  it('os dois formatos recusados: erro sem segredo, sem X-Token e sem token de acesso', async () => {
    // Sankhya que devolve na mensagem o que recebeu (pior caso)
    sankhyaFalso((c) => ({ status: 401, json: { error: `recusado: ${c.cabecalhos.get('authorization')} ${c.cabecalhos.get('x-token')} ${c.corpo} AT1` } }));

    const erro = await consultarSankhya(1, configOauth(), cred, 'cabo').catch((e) => e);

    expect(erro).toBeInstanceOf(ErroErp);
    expect(erro.message).toContain('HTTP 401');
    for (const segredo of ['segredo-do-cliente', 'xtoken-secreto', Buffer.from('cid:segredo-do-cliente').toString('base64')]) {
      expect(erro.message).not.toContain(segredo);
    }
    expect(chamadas).toHaveLength(2);
  });

  it('expires_in 300: a sessão vale 240 s e é renovada antes de vencer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
    let logins = 0;
    sankhyaFalso((c) => (ehLogin(c) ? (logins++, { json: { access_token: `AT${logins}`, expires_in: 300 } }) : { json: CONSULTA_OK }));

    await consultarSankhya(1, configOauth(), cred, 'cabo');
    vi.setSystemTime(new Date('2026-12-16T12:03:59Z'));
    await consultarSankhya(1, configOauth(), cred, 'fio');
    expect(logins).toBe(1);

    vi.setSystemTime(new Date('2026-12-16T12:04:01Z'));
    await consultarSankhya(1, configOauth(), cred, 'tomada');
    expect(logins).toBe(2);
    expect(chamadas.at(-1)?.cabecalhos.get('authorization')).toBe('Bearer AT2');
  });
});
