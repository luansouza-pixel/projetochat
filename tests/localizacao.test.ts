import { describe, expect, test } from 'vitest';
import { lerCoordenadas, linkMapa } from '../lib/localizacao';
import { validarLocalizacao } from '../lib/localizacaoApi';
import { textoDaEntrada, textoDaSaida } from '../lib/whatsapp/tipos';

describe('lerCoordenadas', () => {
  test('aceita "lat, long" com vírgula, ponto-e-vírgula e espaços', () => {
    expect(lerCoordenadas('-23.5505, -46.6333')).toEqual({ latitude: -23.5505, longitude: -46.6333 });
    expect(lerCoordenadas('-23.5505,-46.6333')).toEqual({ latitude: -23.5505, longitude: -46.6333 });
    expect(lerCoordenadas(' -23.5505 ; -46.6333 ')).toEqual({ latitude: -23.5505, longitude: -46.6333 });
  });
  test('recusa fora da faixa e texto', () => {
    expect(lerCoordenadas('91, 0')).toBeNull();
    expect(lerCoordenadas('0, 181')).toBeNull();
    expect(lerCoordenadas('abc')).toBeNull();
    expect(lerCoordenadas('')).toBeNull();
  });
});

describe('validarLocalizacao', () => {
  test('aceita números válidos e apara nome/endereço', () => {
    expect(validarLocalizacao({ latitude: -23.5, longitude: -46.6, nome: '  Obra ', endereco: '' })).toEqual({ latitude: -23.5, longitude: -46.6, nome: 'Obra' });
    expect(validarLocalizacao({ latitude: 0, longitude: 0 })).toEqual({ latitude: 0, longitude: 0 });
  });
  test('recusa o resto', () => {
    for (const v of [null, {}, { latitude: 'x', longitude: 1 }, { latitude: 91, longitude: 0 }, { latitude: 0, longitude: -181 }, { latitude: NaN, longitude: 0 }]) {
      expect(() => validarLocalizacao(v)).toThrow('Localização inválida.');
    }
  });
  test('nome e endereço limitados a 200 caracteres', () => {
    expect(validarLocalizacao({ latitude: 1, longitude: 1, nome: 'a'.repeat(300) }).nome).toHaveLength(200);
  });
});

test('linkMapa', () => {
  expect(linkMapa({ latitude: -23.5505, longitude: -46.6333 })).toBe('https://www.google.com/maps?q=-23.5505,-46.6333');
});

describe('textos de resumo', () => {
  test('saída', () => {
    expect(textoDaSaida({ tipo: 'texto', texto: 'oi' })).toBe('oi');
    expect(textoDaSaida({ tipo: 'midia', midia: 'imagem', arquivoId: 1, legenda: 'peça' })).toBe('peça');
    expect(textoDaSaida({ tipo: 'midia', midia: 'documento', arquivoId: 1 })).toBe('[documento]');
    expect(textoDaSaida({ tipo: 'midia', midia: 'audio', arquivoId: 1 })).toBe('[áudio]');
    expect(textoDaSaida({ tipo: 'localizacao', localizacao: { latitude: 1, longitude: 2, nome: 'Obra' } })).toBe('[localização] Obra');
    expect(textoDaSaida({ tipo: 'localizacao', localizacao: { latitude: 1, longitude: 2 } })).toBe('[localização]');
  });
  test('entrada', () => {
    const base = { wamid: 'w', de: '55', recebidaEm: new Date() };
    expect(textoDaEntrada({ ...base, tipo: 'texto', texto: 'oi' })).toBe('oi');
    expect(textoDaEntrada({ ...base, tipo: 'midia', texto: '[imagem]', midia: { tipo: 'imagem' } })).toBe('[imagem]');
    expect(textoDaEntrada({ ...base, tipo: 'localizacao', localizacao: { latitude: 1, longitude: 2, nome: 'Obra' } })).toBe('[localização] Obra');
    expect(textoDaEntrada({ ...base, tipo: 'outro' })).toBe('');
  });
});

describe('vírgula decimal (revisão final)', () => {
  test('"-23,5" é um número com vírgula, não um par de coordenadas', () => {
    expect(lerCoordenadas('-23,5')).toBeNull();
    expect(lerCoordenadas('-23,5505')).toBeNull();
  });
  test('pares continuam aceitos: com ponto decimal, com vírgula + espaço, ou ponto-e-vírgula', () => {
    expect(lerCoordenadas('-23.5505,-46.6333')).toEqual({ latitude: -23.5505, longitude: -46.6333 });
    expect(lerCoordenadas('-23.5505, -46.6333')).toEqual({ latitude: -23.5505, longitude: -46.6333 });
    expect(lerCoordenadas('-23, -46')).toEqual({ latitude: -23, longitude: -46 });
    expect(lerCoordenadas('-23;-46')).toEqual({ latitude: -23, longitude: -46 });
  });
});
