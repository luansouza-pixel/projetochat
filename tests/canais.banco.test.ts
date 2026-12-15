import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handlerCanais from '../pages/api/canais/index';
import handlerRecursos from '../pages/api/canais/recursos';
import { MSG_QRCODE_DESLIGADO } from '../lib/whatsapp/qrcode/habilitado';
import { chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin } from './banco';

describe('canal por QR Code (só testes)', () => {
  let token: string;

  beforeEach(async () => {
    await limparBanco();
    const { empresaId } = await criarEmpresaTeste();
    ({ token } = await sessaoAdmin(empresaId));
  });
  afterEach(() => vi.unstubAllEnvs());

  const criarQr = () =>
    chamarRota(handlerCanais, { metodo: 'POST', token, corpo: { nome: 'Celular de teste', numero: '5511977770000', provedor: 'WHATSAPP_QRCODE' } });

  it('sem WHATSAPP_QRCODE=1 não deixa criar canal por QR Code', async () => {
    vi.stubEnv('WHATSAPP_QRCODE', '');
    const r = await criarQr();
    expect(r.status).toBe(400);
    expect(r.corpo).toEqual({ erro: MSG_QRCODE_DESLIGADO });
  });

  it('com WHATSAPP_QRCODE=1 cria o canal', async () => {
    vi.stubEnv('WHATSAPP_QRCODE', '1');
    const r = await criarQr();
    expect(r.status).toBe(201);
    expect(r.corpo).toMatchObject({ provedor: 'WHATSAPP_QRCODE', numero: '5511977770000' });
  });

  it('recursos informa se o QR Code está ligado', async () => {
    vi.stubEnv('WHATSAPP_QRCODE', '');
    expect((await chamarRota(handlerRecursos, { metodo: 'GET', token })).corpo).toEqual({ qrcode: false });
    vi.stubEnv('WHATSAPP_QRCODE', '1');
    expect((await chamarRota(handlerRecursos, { metodo: 'GET', token })).corpo).toEqual({ qrcode: true });
  });
});
