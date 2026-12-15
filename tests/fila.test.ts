import { describe, expect, test } from 'vitest';
import { dentroDaJanela, proximaTentativa } from '../lib/whatsapp/fila';

const agora = new Date('2026-12-12T12:00:00Z');
const minutos = (m: number) => new Date(agora.getTime() - m * 60000);

describe('dentroDaJanela (24h do WhatsApp)', () => {
  test('última mensagem do cliente há 23h59 está dentro', () => {
    expect(dentroDaJanela(minutos(23 * 60 + 59), agora)).toBe(true);
  });

  test('há 24h01 está fora', () => {
    expect(dentroDaJanela(minutos(24 * 60 + 1), agora)).toBe(false);
  });

  test('sem mensagem do cliente está fora', () => {
    expect(dentroDaJanela(null, agora)).toBe(false);
  });
});

describe('proximaTentativa', () => {
  test('backoff de 30s, 2min, 10min, 30min e 2h', () => {
    const esperado = [30, 120, 600, 1800, 7200];
    esperado.forEach((segundos, i) => {
      expect(proximaTentativa(i + 1, agora)?.getTime()).toBe(agora.getTime() + segundos * 1000);
    });
  });

  test('depois da 5ª falha desiste', () => {
    expect(proximaTentativa(6, agora)).toBeNull();
  });
});
