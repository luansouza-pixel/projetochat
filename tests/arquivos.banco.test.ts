import { mkdtempSync, existsSync, readdirSync, utimesSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { beforeEach, describe, expect, test } from 'vitest';
import { caminhoAbsoluto, lerArquivo, limparArquivos, salvarArquivo } from '../lib/arquivos/armazenamento';
import { prisma } from '../lib/prisma';
import { criarEmpresaTeste, limparBanco } from './banco';

const agora = new Date();
const horasAtras = (h: number) => new Date(agora.getTime() - h * 3600000);
let pasta: string;

beforeEach(async () => {
  await limparBanco();
  pasta = mkdtempSync(path.join(tmpdir(), 'arquivos-'));
  process.env.PASTA_ARQUIVOS = pasta;
});

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

async function conversaDe(empresaId: number, canalId: number) {
  const contato = await prisma.contato.create({ data: { empresaId, nome: 'João', telefone: '5511988887777' } });
  return prisma.conversa.create({ data: { empresaId, canalId, contatoId: contato.id, protocolo: `P-${Math.random()}` } });
}

describe('armazenamento de arquivos', () => {
  test('salva em <pasta>/<empresaId>/<uuid>, registra e lê os mesmos bytes', async () => {
    const { empresaId } = await criarEmpresaTeste();
    const arquivo = await salvarArquivo({ empresaId, dados: png, nome: 'foto.png', mime: 'image/png' });
    expect(arquivo.caminho).toMatch(new RegExp(`^${empresaId}/[0-9a-f-]{36}$`));
    expect(arquivo.tamanho).toBe(png.length);
    expect(arquivo.nome).toBe('foto.png');
    expect(existsSync(path.join(pasta, arquivo.caminho))).toBe(true);
    expect((await lerArquivo(arquivo)).equals(png)).toBe(true);
  });

  test('caminho fora da pasta é recusado', () => {
    expect(() => caminhoAbsoluto('../x')).toThrow();
    expect(() => caminhoAbsoluto('1/../../x')).toThrow();
    expect(() => caminhoAbsoluto('C:/x')).toThrow();
    expect(() => caminhoAbsoluto('/etc/passwd')).toThrow();
  });

  test('limpeza: soltos há mais de 24h e órfãos do disco saem; o resto fica', async () => {
    const { empresaId, canalId } = await criarEmpresaTeste();
    const solto25 = await salvarArquivo({ empresaId, dados: png, nome: 'a.png', mime: 'image/png' });
    const solto23 = await salvarArquivo({ empresaId, dados: png, nome: 'b.png', mime: 'image/png' });
    const naMensagem = await salvarArquivo({ empresaId, dados: png, nome: 'c.png', mime: 'image/png' });
    const noInterno = await salvarArquivo({ empresaId, dados: png, nome: 'd.png', mime: 'image/png' });
    await prisma.arquivo.update({ where: { id: solto25.id }, data: { criadoEm: horasAtras(25) } });
    await prisma.arquivo.update({ where: { id: solto23.id }, data: { criadoEm: horasAtras(23) } });
    await prisma.arquivo.updateMany({ where: { id: { in: [naMensagem.id, noInterno.id] } }, data: { criadoEm: horasAtras(25) } });

    const conversa = await conversaDe(empresaId, canalId);
    await prisma.mensagem.create({ data: { conversaId: conversa.id, direcao: 'ENTRADA', origem: 'CONTATO', tipo: 'imagem', texto: '[imagem]', arquivoId: naMensagem.id } });
    const u1 = await prisma.usuario.create({ data: { empresaId, nome: 'A', email: `a${Math.random()}@t.local`, senhaHash: 'x' } });
    const u2 = await prisma.usuario.create({ data: { empresaId, nome: 'B', email: `b${Math.random()}@t.local`, senhaHash: 'x' } });
    await prisma.mensagemInterna.create({ data: { empresaId, remetenteId: u1.id, destinatarioId: u2.id, tipo: 'imagem', texto: '[imagem]', arquivoId: noInterno.id } });

    // Arquivo no disco sem linha no banco, modificado há 2h
    const orfao = path.join(pasta, String(empresaId), '11111111-1111-1111-1111-111111111111');
    writeFileSync(orfao, png);
    utimesSync(orfao, horasAtras(2), horasAtras(2));

    expect(await limparArquivos(agora)).toEqual({ removidos: 2 });
    const restantes = (await prisma.arquivo.findMany({ orderBy: { id: 'asc' } })).map((a) => a.id);
    expect(restantes).toEqual([solto23.id, naMensagem.id, noInterno.id]);
    expect(existsSync(path.join(pasta, solto25.caminho))).toBe(false);
    expect(existsSync(orfao)).toBe(false);
    expect(existsSync(path.join(pasta, solto23.caminho))).toBe(true);
  });

  test('órfão recente do disco (gravação em andamento) não é apagado', async () => {
    const { empresaId } = await criarEmpresaTeste();
    mkdirSync(path.join(pasta, String(empresaId)), { recursive: true });
    const recente = path.join(pasta, String(empresaId), '22222222-2222-2222-2222-222222222222');
    writeFileSync(recente, png);
    expect(await limparArquivos(agora)).toEqual({ removidos: 0 });
    expect(existsSync(recente)).toBe(true);
  });

  test('empresa apagada: a limpeza esvazia a pasta dela', async () => {
    const { empresaId } = await criarEmpresaTeste();
    const a = await salvarArquivo({ empresaId, dados: png, nome: 'a.png', mime: 'image/png' });
    utimesSync(path.join(pasta, a.caminho), horasAtras(2), horasAtras(2));
    await prisma.empresa.delete({ where: { id: empresaId } });
    await limparArquivos(agora);
    const resto = existsSync(path.join(pasta, String(empresaId))) ? readdirSync(path.join(pasta, String(empresaId))) : [];
    expect(resto).toEqual([]);
  });
});
