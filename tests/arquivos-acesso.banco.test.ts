import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { beforeEach, describe, expect, test } from 'vitest';
import { arquivoVisivel, LIMITE_UPLOAD, registrarUpload } from '../lib/arquivos/acesso';
import { salvarArquivo } from '../lib/arquivos/armazenamento';
import type { Contexto } from '../lib/auth';
import type { Permissao } from '../lib/permissoes';
import { prisma } from '../lib/prisma';
import { criarEmpresaTeste, limparBanco } from './banco';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

beforeEach(async () => {
  await limparBanco();
  process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'arquivos-'));
});

async function usuario(empresaId: number, opcoes: { filiais?: number[] | null } = {}): Promise<Contexto> {
  const u = await prisma.usuario.create({
    data: { empresaId, nome: 'Operador', email: `op-${Math.random()}@t.local`, senhaHash: 'x', todasFiliais: opcoes.filiais == null },
  });
  const permissoes: Permissao[] = ['atendimento.ver', 'atendimento.todas', 'atendimento.responder', 'interno.usar'];
  return {
    sessaoId: 's',
    usuario: { id: u.id, nome: u.nome, email: u.email, superAdmin: false, empresaId },
    empresaId,
    perfil: null,
    permissoes: new Set(permissoes),
    filiais: opcoes.filiais ?? null,
  };
}

async function status(promessa: Promise<unknown>): Promise<number | 'ok'> {
  try {
    await promessa;
    return 'ok';
  } catch (erro) {
    return (erro as { status?: number }).status ?? -1;
  }
}

describe('registrarUpload', () => {
  test('png válido vira arquivo do usuário', async () => {
    const { empresaId } = await criarEmpresaTeste();
    const ctx = await usuario(empresaId);
    const resumo = await registrarUpload(ctx, { dados: png, nome: 'foto.png', voz: false });
    expect(resumo).toEqual({ id: expect.any(Number), nome: 'foto.png', mime: 'image/png', tamanho: png.length });
    const linha = await prisma.arquivo.findUniqueOrThrow({ where: { id: resumo.id } });
    expect(linha.enviadoPorId).toBe(ctx.usuario.id);
    expect(linha.empresaId).toBe(empresaId);
  });

  test('html disfarçado de pdf é recusado', async () => {
    const { empresaId } = await criarEmpresaTeste();
    const ctx = await usuario(empresaId);
    await expect(registrarUpload(ctx, { dados: Buffer.from('<!DOCTYPE html><p>oi'), nome: 'a.pdf', voz: false })).rejects.toMatchObject({
      status: 400,
      message: 'Tipo de arquivo não permitido.',
    });
    expect(await prisma.arquivo.count()).toBe(0);
  });

  test('vazio → 400; acima de 16 MB → 413', async () => {
    const { empresaId } = await criarEmpresaTeste();
    const ctx = await usuario(empresaId);
    await expect(registrarUpload(ctx, { dados: Buffer.alloc(0), nome: 'a.png', voz: false })).rejects.toMatchObject({ status: 400, message: 'Arquivo vazio.' });
    const grande = Buffer.concat([png, Buffer.alloc(LIMITE_UPLOAD + 1 - png.length)]);
    await expect(registrarUpload(ctx, { dados: grande, nome: 'a.png', voz: false })).rejects.toMatchObject({ status: 413, message: 'Arquivo maior que 16 MB.' });
  });

  test('voz exige áudio gravado', async () => {
    const { empresaId } = await criarEmpresaTeste();
    const ctx = await usuario(empresaId);
    expect(await status(registrarUpload(ctx, { dados: png, nome: 'a.png', voz: true }))).toBe(400);
  });
});

describe('arquivoVisivel', () => {
  test('arquivo solto: só quem subiu', async () => {
    const { empresaId } = await criarEmpresaTeste();
    const dono = await usuario(empresaId);
    const colega = await usuario(empresaId);
    const a = await salvarArquivo({ empresaId, dados: png, nome: 'a.png', mime: 'image/png', enviadoPorId: dono.usuario.id });
    expect((await arquivoVisivel(dono, a.id)).id).toBe(a.id);
    expect(await status(arquivoVisivel(colega, a.id))).toBe(404);
  });

  test('outra empresa → 404', async () => {
    const e1 = await criarEmpresaTeste();
    const e2 = await criarEmpresaTeste();
    const dono = await usuario(e1.empresaId);
    const estranho = await usuario(e2.empresaId);
    const a = await salvarArquivo({ empresaId: e1.empresaId, dados: png, nome: 'a.png', mime: 'image/png', enviadoPorId: dono.usuario.id });
    expect(await status(arquivoVisivel(estranho, a.id))).toBe(404);
    expect(await status(arquivoVisivel(dono, 999999))).toBe(404);
  });

  test('mensagem de conversa de filial que o operador não vê → 404; quem vê abre', async () => {
    const { empresaId, canalId } = await criarEmpresaTeste();
    const filialA = await prisma.filial.create({ data: { empresaId, nome: 'A', codigo: 'A' } });
    const filialB = await prisma.filial.create({ data: { empresaId, nome: 'B', codigo: 'B' } });
    const contato = await prisma.contato.create({ data: { empresaId, nome: 'João', telefone: '5511988887777' } });
    const conversa = await prisma.conversa.create({ data: { empresaId, canalId, contatoId: contato.id, filialId: filialB.id, protocolo: 'P1' } });
    const a = await salvarArquivo({ empresaId, dados: png, nome: 'a.png', mime: 'image/png' });
    await prisma.mensagem.create({ data: { conversaId: conversa.id, direcao: 'ENTRADA', origem: 'CONTATO', tipo: 'imagem', texto: '[imagem]', arquivoId: a.id } });

    const soFilialA = await usuario(empresaId, { filiais: [filialA.id] });
    const todas = await usuario(empresaId);
    expect(await status(arquivoVisivel(soFilialA, a.id))).toBe(404);
    expect(await status(arquivoVisivel(todas, a.id))).toBe('ok');
  });

  test('chat interno: remetente e destinatário abrem; terceiro não', async () => {
    const { empresaId } = await criarEmpresaTeste();
    const remetente = await usuario(empresaId);
    const destinatario = await usuario(empresaId);
    const terceiro = await usuario(empresaId);
    const a = await salvarArquivo({ empresaId, dados: png, nome: 'a.png', mime: 'image/png', enviadoPorId: remetente.usuario.id });
    await prisma.mensagemInterna.create({
      data: { empresaId, remetenteId: remetente.usuario.id, destinatarioId: destinatario.usuario.id, tipo: 'imagem', texto: '[imagem]', arquivoId: a.id },
    });
    expect(await status(arquivoVisivel(remetente, a.id))).toBe('ok');
    expect(await status(arquivoVisivel(destinatario, a.id))).toBe('ok');
    expect(await status(arquivoVisivel(terceiro, a.id))).toBe(404);
  });
});

describe('correção da revisão final — acesso', () => {
  test('quem só usa o chat interno não abre arquivo de conversa com cliente (nem na fila)', async () => {
    const { empresaId, canalId } = await criarEmpresaTeste();
    const contato = await prisma.contato.create({ data: { empresaId, nome: 'João', telefone: '5511988887777' } });
    const conversa = await prisma.conversa.create({ data: { empresaId, canalId, contatoId: contato.id, protocolo: 'P-FILA', status: 'FILA' } });
    const a = await salvarArquivo({ empresaId, dados: png, nome: 'doc.png', mime: 'image/png' });
    await prisma.mensagem.create({ data: { conversaId: conversa.id, direcao: 'ENTRADA', origem: 'CONTATO', tipo: 'imagem', texto: '[imagem]', arquivoId: a.id } });
    const soInterno = await usuario(empresaId);
    soInterno.permissoes = new Set<Permissao>(['interno.usar']);
    expect(await status(arquivoVisivel(soInterno, a.id))).toBe(404);
  });
});
