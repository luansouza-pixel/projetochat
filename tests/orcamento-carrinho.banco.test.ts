import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { beforeEach, describe, expect, test } from 'vitest';
import { arquivoVisivel } from '../lib/arquivos/acesso';
import { limparArquivos, salvarArquivo } from '../lib/arquivos/armazenamento';
import type { Contexto } from '../lib/auth';
import { abrirCarrinho, adicionarItem, cancelarCarrinho, carrinhoAberto, removerItem } from '../lib/orcamento/carrinho';
import type { Permissao } from '../lib/permissoes';
import { prisma } from '../lib/prisma';
import { autorizarNumero, criarEmpresaTeste, limparBanco } from './banco';

beforeEach(async () => {
  await limparBanco();
  process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'orcamento-'));
});

async function cenario() {
  const { empresaId } = await criarEmpresaTeste();
  const numero = await autorizarNumero(empresaId, '5511988887777');
  return { empresaId, numeroId: numero.id };
}

const cabo = { codProd: 10234, descricao: 'CABO 2,5MM', unidade: 'RL', quantidade: 10 };

describe('carrinho do orçamento', () => {
  test('abre, reabre o mesmo rascunho e some depois de cancelado', async () => {
    const { empresaId, numeroId } = await cenario();
    expect(await carrinhoAberto(empresaId, numeroId)).toBeNull();

    const aberto = await abrirCarrinho({ empresaId, numeroAutorizadoId: numeroId, conversaId: null, codParc: 77 });
    expect(aberto).toMatchObject({ status: 'RASCUNHO', codParc: 77, itens: [] });
    expect((await carrinhoAberto(empresaId, numeroId))?.id).toBe(aberto.id);

    await cancelarCarrinho(aberto.id);
    expect(await carrinhoAberto(empresaId, numeroId)).toBeNull();
    expect((await prisma.orcamento.findUniqueOrThrow({ where: { id: aberto.id } })).status).toBe('CANCELADO');
  });

  test('o mesmo produto soma a quantidade; outro produto vira outro item, na ordem', async () => {
    const { empresaId, numeroId } = await cenario();
    const { id } = await abrirCarrinho({ empresaId, numeroAutorizadoId: numeroId, conversaId: null, codParc: 77 });
    await adicionarItem(id, cabo);
    await adicionarItem(id, { codProd: 555, descricao: 'FITA ISOLANTE', unidade: 'UN', quantidade: 2 });
    await adicionarItem(id, { ...cabo, quantidade: 2.5 });

    const carrinho = await carrinhoAberto(empresaId, numeroId);
    expect(carrinho?.itens.map((i) => [i.codProd, Number(i.quantidade), i.ordem])).toEqual([
      [10234, 12.5, 1],
      [555, 2, 2],
    ]);

    await removerItem(id, 10234);
    expect((await carrinhoAberto(empresaId, numeroId))?.itens.map((i) => i.codProd)).toEqual([555]);
  });

  test('quantidade zero, negativa ou inválida é recusada', async () => {
    const { empresaId, numeroId } = await cenario();
    const { id } = await abrirCarrinho({ empresaId, numeroAutorizadoId: numeroId, conversaId: null, codParc: 77 });
    for (const quantidade of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(adicionarItem(id, { ...cabo, quantidade })).rejects.toThrow('Quantidade inválida.');
    }
  });

  test('no máximo 30 itens diferentes por orçamento (somar quantidade de item existente continua valendo)', async () => {
    const { empresaId, numeroId } = await cenario();
    const { id } = await abrirCarrinho({ empresaId, numeroAutorizadoId: numeroId, conversaId: null, codParc: 77 });
    for (let i = 1; i <= 30; i++) await adicionarItem(id, { ...cabo, codProd: i });
    await expect(adicionarItem(id, { ...cabo, codProd: 31 })).rejects.toThrow('Limite de 30 itens por orçamento.');
    await adicionarItem(id, { ...cabo, codProd: 5, quantidade: 1 });
    expect(await prisma.orcamentoItem.count({ where: { orcamentoId: id } })).toBe(30);
  });

  test('carrinho de outra empresa não é alterado nem cancelado', async () => {
    const { empresaId, numeroId } = await cenario();
    const { empresaId: outra } = await criarEmpresaTeste();
    const { id } = await abrirCarrinho({ empresaId, numeroAutorizadoId: numeroId, conversaId: null, codParc: 77 });
    await expect(adicionarItem(id, cabo, outra)).rejects.toThrow('Este orçamento não está mais em montagem.');
    await cancelarCarrinho(id, outra);
    await removerItem(id, 10234, outra).catch(() => undefined);
    expect((await prisma.orcamento.findUniqueOrThrow({ where: { id } })).status).toBe('RASCUNHO');
  });

  test('orçamento que já saiu do rascunho não aceita itens', async () => {
    const { empresaId, numeroId } = await cenario();
    const { id } = await abrirCarrinho({ empresaId, numeroAutorizadoId: numeroId, conversaId: null, codParc: 77 });
    await prisma.orcamento.update({ where: { id }, data: { status: 'ENVIADO' } });
    await expect(adicionarItem(id, cabo)).rejects.toThrow('Este orçamento não está mais em montagem.');
  });
});

describe('PDF do orçamento', () => {
  async function usuario(empresaId: number, permissoes: Permissao[]): Promise<Contexto> {
    const u = await prisma.usuario.create({ data: { empresaId, nome: 'Vendedor', email: `v-${Math.random()}@t.local`, senhaHash: 'x' } });
    return {
      sessaoId: 's',
      usuario: { id: u.id, nome: u.nome, email: u.email, superAdmin: false, empresaId },
      empresaId,
      perfil: null,
      permissoes: new Set(permissoes),
      filiais: null,
    };
  }

  async function pdfDeOrcamento(empresaId: number) {
    const arquivo = await salvarArquivo({ empresaId, dados: Buffer.from('%PDF-1.4 teste'), nome: 'orcamento-12345.pdf', mime: 'application/pdf', enviadoPorId: null });
    await prisma.orcamento.create({ data: { empresaId, status: 'ENVIADO', nunota: 12345, arquivoId: arquivo.id } });
    return arquivo;
  }

  const status = async (p: Promise<unknown>) => p.then(() => 'ok' as const, (e: { status?: number }) => e.status ?? -1);

  test('quem tem "Ver orçamentos" abre; sem a permissão ou de outra empresa, 404', async () => {
    const { empresaId } = await cenario();
    const { empresaId: outraEmpresa } = await criarEmpresaTeste();
    const pdf = await pdfDeOrcamento(empresaId);

    expect(await status(arquivoVisivel(await usuario(empresaId, ['orcamentos.ver']), pdf.id))).toBe('ok');
    expect(await status(arquivoVisivel(await usuario(empresaId, ['atendimento.ver', 'atendimento.todas']), pdf.id))).toBe(404);
    expect(await status(arquivoVisivel(await usuario(outraEmpresa, ['orcamentos.ver']), pdf.id))).toBe(404);
  });

  test('usuário com filial restrita não abre o PDF de orçamento de número de outra filial', async () => {
    const { empresaId, numeroId } = await cenario();
    const matriz = await prisma.filial.create({ data: { empresaId, nome: 'Matriz', codigo: '1' } });
    const loja = await prisma.filial.create({ data: { empresaId, nome: 'Loja', codigo: '2' } });
    await prisma.numeroAutorizado.update({ where: { id: numeroId }, data: { filialId: loja.id } });
    const pdf = await pdfDeOrcamento(empresaId);
    await prisma.orcamento.updateMany({ where: { arquivoId: pdf.id }, data: { numeroAutorizadoId: numeroId } });
    const daMatriz = { ...(await usuario(empresaId, ['orcamentos.ver'])), filiais: [matriz.id] };
    const daLoja = { ...(await usuario(empresaId, ['orcamentos.ver'])), filiais: [loja.id] };
    expect(await status(arquivoVisivel(daMatriz, pdf.id))).toBe(404);
    expect(await status(arquivoVisivel(daLoja, pdf.id))).toBe('ok');
  });

  test('a limpeza de arquivos soltos não apaga o PDF de um orçamento', async () => {
    const { empresaId } = await cenario();
    const pdf = await pdfDeOrcamento(empresaId);
    const solto = await salvarArquivo({ empresaId, dados: Buffer.from('%PDF-1.4 solto'), nome: 'solto.pdf', mime: 'application/pdf' });

    await limparArquivos(new Date(Date.now() + 2 * 24 * 3600 * 1000));

    expect(await prisma.arquivo.findUnique({ where: { id: pdf.id } })).not.toBeNull();
    expect(await prisma.arquivo.findUnique({ where: { id: solto.id } })).toBeNull();
  });
});
