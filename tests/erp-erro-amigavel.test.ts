import { expect, test } from 'vitest';
import { erroAmigavel } from '../lib/erp/erroAmigavel';

test('acesso negado vira pedido ao TI com o usuário da API e a entidade', () => {
  expect(erroAmigavel('O Sankhya recusou a leitura de Produto: Acesso negado ao serviço: CRUDServiceProvider.loadRecords para o usuario: 383 - API.ESTOQUE  - Atributo: Produto')).toBe(
    'O usuário da API no Sankhya (API.ESTOQUE) não tem permissão para ler Produto. Peça ao TI do Sankhya para liberar.',
  );
});

test('acesso negado sem entidade usa "os dados"', () => {
  expect(erroAmigavel('Acesso negado ao serviço: DbExplorerSP.executeQuery para o usuario: 383 - API.ESTOQUE')).toBe(
    'O usuário da API no Sankhya (API.ESTOQUE) não tem permissão para ler os dados. Peça ao TI do Sankhya para liberar.',
  );
});

test.each([
  'O ERP não respondeu em 15 segundos (api.sankhya.com.br).',
  'Servidor não encontrado: api.sankhya.com.br. Confira o endereço.',
  'Conexão recusada por 10.0.0.5:8180. O serviço está ligado nessa porta?',
  'Não foi possível conectar a api.sankhya.com.br (ECONNRESET).',
])('sem resposta: %s', (m) => {
  expect(erroAmigavel(m)).toBe('O Sankhya não respondeu. Tente de novo em alguns minutos.');
});

test.each(['O Sankhya recusou o login (HTTP 401): invalid_client', 'O Sankhya recusou o login: Usuário/Senha inválido'])('login recusado: %s', (m) => {
  expect(erroAmigavel(m)).toBe('O Sankhya recusou o login da API. Confira as credenciais com o administrador.');
});

test('outros passam iguais; null fica null', () => {
  expect(erroAmigavel('Mapeamento errado')).toBe('Mapeamento errado');
  expect(erroAmigavel(null)).toBeNull();
});
