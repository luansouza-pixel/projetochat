import { expect, test } from 'vitest';
import { lembrarBusca } from '../lib/historicoBusca';

test('põe o termo no início sem duplicar (sem diferenciar maiúsculas)', () => {
  expect(lembrarBusca(['cabo', 'tomada'], 'CABO')).toEqual(['CABO', 'tomada']);
});
test('ignora termo vazio e apara espaços', () => {
  expect(lembrarBusca(['a'], '  ')).toEqual(['a']);
  expect(lembrarBusca([], '  fita ')).toEqual(['fita']);
});
test('guarda no máximo 8', () => {
  const nove = ['1', '2', '3', '4', '5', '6', '7', '8'];
  expect(lembrarBusca(nove, 'novo')).toEqual(['novo', '1', '2', '3', '4', '5', '6', '7']);
});
