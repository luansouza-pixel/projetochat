import { expect, test } from 'vitest';
import { lerQuantidadeItem, totalDoItem } from '../lib/orcamento/montar';

test('quantidade digitada: vírgula ou ponto, até 3 casas; o resto é inválido', () => {
  expect(lerQuantidadeItem('10')).toBe(10);
  expect(lerQuantidadeItem(' 2,5 ')).toBe(2.5);
  expect(lerQuantidadeItem('0.125')).toBe(0.125);
  for (const ruim of ['', '0', '0,000', '-1', '1,2345', 'dez', '100000', '1.000,5']) expect(lerQuantidadeItem(ruim)).toBeNull();
});

test('total do item arredonda para cima no meio centavo, como no servidor', () => {
  expect(totalDoItem(100.45, 10)).toBe(1004.5);
  expect(totalDoItem(1.005, 1)).toBe(1.01);
  expect(totalDoItem(0.35, 0.5)).toBe(0.18);
});
