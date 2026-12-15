import { describe, expect, test } from 'vitest';
import { chaveTelefone, normalizarTelefone } from '../lib/telefone';

describe('normalizarTelefone', () => {
  test('número brasileiro formatado ganha o DDI 55', () => {
    expect(normalizarTelefone('(11) 98888-7777')).toBe('5511988887777');
  });

  test('número com +55 fica só com dígitos', () => {
    expect(normalizarTelefone('+55 11 98888-7777')).toBe('5511988887777');
  });

  test('fixo com DDD ganha o DDI', () => {
    expect(normalizarTelefone('11 3333-4444')).toBe('551133334444');
  });

  test('número curto demais é inválido', () => {
    expect(normalizarTelefone('123')).toBeNull();
  });

  test('vazio é inválido', () => {
    expect(normalizarTelefone('')).toBeNull();
  });
});

describe('chaveTelefone', () => {
  test('celular BR com nono dígito perde o 9', () => {
    expect(chaveTelefone('5511988887777')).toBe('551188887777');
  });

  test('celular BR já sem o nono dígito fica igual', () => {
    expect(chaveTelefone('551188887777')).toBe('551188887777');
  });

  test('fixo BR não muda', () => {
    expect(chaveTelefone('551133334444')).toBe('551133334444');
  });

  test('número estrangeiro não muda', () => {
    expect(chaveTelefone('14155550100')).toBe('14155550100');
  });

  test('as duas formas do mesmo celular geram a mesma chave', () => {
    expect(chaveTelefone(normalizarTelefone('(11) 98888-7777')!)).toBe(chaveTelefone('551188887777'));
  });
});
