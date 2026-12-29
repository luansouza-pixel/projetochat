import { describe, expect, test } from 'vitest';
import { filtrarRespostas, lerAtalho } from '../lib/respostasRapidas';

const lista = [
  { id: 1, atalho: 'horario', texto: 'Das 8h às 18h.' },
  { id: 2, atalho: 'prazo', texto: 'Entregamos no horário combinado.' },
];
const ids = (campo: string) => filtrarRespostas(campo, lista)?.map((r) => r.id) ?? null;

describe('filtrarRespostas', () => {
  test.each([
    ['/', [1, 2]],
    ['/pra', [2]],
    ['/HOR', [1, 2]],
    ['/horário', [1, 2]],
    ['/nada', []],
    ['', null],
    ['oi', null],
    ['1/2', null],
    ['/prazo de entrega', null],
  ])('"%s"', (campo, esperado) => expect(ids(campo)).toEqual(esperado));
});

test.each([
  ['/Prazo', 'prazo'],
  [' boas-vindas ', 'boas-vindas'],
  ['dois nomes', null],
  ['/', null],
  ['preço', null],
  [5, null],
])('lerAtalho(%s)', (valor, esperado) => expect(lerAtalho(valor)).toBe(esperado));
