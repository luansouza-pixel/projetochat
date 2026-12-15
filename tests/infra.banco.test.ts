import { beforeEach, expect, test } from 'vitest';
import { prisma } from '../lib/prisma';
import { criarEmpresaTeste, limparBanco } from './banco';

beforeEach(limparBanco);

test('criarEmpresaTeste monta empresa, canal e ConfigBot apontando para Vendas', async () => {
  const { empresaId, departamentoId } = await criarEmpresaTeste();
  const config = await prisma.configBot.findUnique({ where: { empresaId } });
  expect(config?.departamentoPadraoId).toBe(departamentoId);
  expect(config?.exigirCodigoAtivacao).toBe(true);
});
