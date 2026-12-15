import { randomBytes } from 'crypto';
import { afterEach, describe, expect, test } from 'vitest';
import { cifrar, decifrar, hmac } from '../lib/cripto';
import { credenciaisDoCanal, mesclarCredenciais } from '../lib/canais';

const CHAVE = randomBytes(32).toString('base64');
process.env.CHAVE_MESTRA = CHAVE;

afterEach(() => {
  process.env.CHAVE_MESTRA = CHAVE;
});

describe('cifrar/decifrar', () => {
  test('ida e volta devolve o texto original', () => {
    const cifrado = cifrar('abc');
    expect(cifrado.startsWith('enc:v1:')).toBe(true);
    expect(decifrar(cifrado)).toBe('abc');
  });

  test('duas cifras do mesmo texto são diferentes', () => {
    expect(cifrar('abc')).not.toBe(cifrar('abc'));
  });

  test('valor sem prefixo (legado) volta como veio', () => {
    expect(decifrar('texto-legado')).toBe('texto-legado');
  });

  test('valor adulterado é rejeitado', () => {
    const cifrado = cifrar('segredo');
    const ultimo = cifrado.slice(-2, -1) === 'A' ? 'B' : 'A';
    const adulterado = cifrado.slice(0, -2) + ultimo + cifrado.slice(-1);
    expect(() => decifrar(adulterado)).toThrow();
  });

  test('sem chave mestra válida lança erro claro', () => {
    delete process.env.CHAVE_MESTRA;
    expect(() => cifrar('x')).toThrow('CHAVE_MESTRA ausente ou inválida no .env');
    process.env.CHAVE_MESTRA = randomBytes(16).toString('base64');
    expect(() => cifrar('x')).toThrow('CHAVE_MESTRA ausente ou inválida no .env');
  });
});

describe('hmac', () => {
  test('é determinístico e depende do texto', () => {
    expect(hmac('a')).toBe(hmac('a'));
    expect(hmac('a')).not.toBe(hmac('b'));
    expect(hmac('a')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('credenciais do canal', () => {
  test('mesclarCredenciais cifra e credenciaisDoCanal decifra', () => {
    const salvas = mesclarCredenciais({}, { apiKey: 'x' });
    expect(salvas.apiKey.startsWith('enc:v1:')).toBe(true);
    expect(credenciaisDoCanal(salvas)).toEqual({ apiKey: 'x' });
  });

  test('valor vazio mantém o que já estava salvo', () => {
    const salvas = mesclarCredenciais({}, { apiKey: 'x' });
    const depois = mesclarCredenciais(salvas, { apiKey: '  ' });
    expect(credenciaisDoCanal(depois)).toEqual({ apiKey: 'x' });
  });

  test('credenciais legadas em texto puro continuam legíveis', () => {
    expect(credenciaisDoCanal({ apiKey: 'antiga' })).toEqual({ apiKey: 'antiga' });
  });
});
