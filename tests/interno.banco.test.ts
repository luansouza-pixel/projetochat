import { createHash } from 'crypto';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { beforeEach, expect, test } from 'vitest';
import { arquivoVisivel } from '../lib/arquivos/acesso';
import { salvarArquivo } from '../lib/arquivos/armazenamento';
import { carregarContexto, COOKIE_SESSAO } from '../lib/auth';
import { prisma } from '../lib/prisma';
import handlerInterno from '../pages/api/interno';
import { chamarRota, criarEmpresaTeste, limparBanco } from './banco';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]);

beforeEach(async () => {
  await limparBanco();
  process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'arquivos-'));
});

/** Usuário com sessão (super admin da empresa, como sessaoAdmin: tem interno.usar) e o contexto carregado dela */
async function pessoa(empresaId: number, nome: string) {
  const u = await prisma.usuario.create({ data: { empresaId, nome, email: `${nome}-${Math.random()}@t.local`, senhaHash: 'x', superAdmin: true } });
  const token = `sessao-${u.id}-${Math.random()}`;
  await prisma.sessao.create({ data: { id: createHash('sha256').update(token).digest('hex'), usuarioId: u.id, empresaId, expiraEm: new Date(Date.now() + 3600000) } });
  const ctx = (await carregarContexto({ cookies: { [COOKIE_SESSAO]: token } } as never))!;
  return { id: u.id, token, ctx };
}

async function tres() {
  const { empresaId } = await criarEmpresaTeste();
  return { empresaId, ana: await pessoa(empresaId, 'Ana'), bia: await pessoa(empresaId, 'Bia'), caio: await pessoa(empresaId, 'Caio') };
}

const enviar = (token: string, corpo: unknown) => chamarRota(handlerInterno, { metodo: 'POST', corpo, token });
const conversaCom = async (token: string, com: number) =>
  (await chamarRota(handlerInterno, { metodo: 'GET', query: { com: String(com) }, token })).corpo as Record<string, unknown>[];

test('imagem para a colega: ela vê o arquivo; um terceiro não abre', async () => {
  const { empresaId, ana, bia, caio } = await tres();
  const a = await salvarArquivo({ empresaId, dados: png, nome: 'peca.png', mime: 'image/png', enviadoPorId: ana.id });
  const r = await enviar(ana.token, { destinatarioId: bia.id, arquivoId: a.id, texto: 'olha essa' });
  expect(r.status).toBe(201);
  expect(r.corpo).toMatchObject({ tipo: 'imagem', texto: 'olha essa', arquivo: { id: a.id, nome: 'peca.png', mime: 'image/png' }, localizacao: null });

  const daBia = await conversaCom(bia.token, ana.id);
  expect(daBia.at(-1)).toMatchObject({ tipo: 'imagem', arquivo: { id: a.id } });
  expect(daBia.at(-1)).not.toHaveProperty('conteudo');
  expect((await arquivoVisivel(bia.ctx, a.id)).id).toBe(a.id);
  await expect(arquivoVisivel(caio.ctx, a.id)).rejects.toMatchObject({ status: 404 });
});

test('arquivo de outro usuário ou já usado → 400', async () => {
  const { empresaId, ana, bia } = await tres();
  const daBia = await salvarArquivo({ empresaId, dados: png, nome: 'x.png', mime: 'image/png', enviadoPorId: bia.id });
  const r = await enviar(ana.token, { destinatarioId: bia.id, arquivoId: daBia.id });
  expect(r.status).toBe(400);
  expect((r.corpo as { erro: string }).erro).toBe('Arquivo inválido.');

  const meu = await salvarArquivo({ empresaId, dados: png, nome: 'y.png', mime: 'image/png', enviadoPorId: ana.id });
  expect((await enviar(ana.token, { destinatarioId: bia.id, arquivoId: meu.id })).status).toBe(201);
  expect((await enviar(ana.token, { destinatarioId: bia.id, arquivoId: meu.id })).status).toBe(400);
});

test('localização chega no GET; inválida → 400; texto puro continua funcionando', async () => {
  const { ana, bia } = await tres();
  expect((await enviar(ana.token, { destinatarioId: bia.id, localizacao: { latitude: -23.5, longitude: -46.6, nome: 'Obra' } })).status).toBe(201);
  expect((await enviar(ana.token, { destinatarioId: bia.id, localizacao: { latitude: 99, longitude: 0 } })).status).toBe(400);
  expect((await enviar(ana.token, { destinatarioId: bia.id, texto: 'oi' })).status).toBe(201);
  const lista = await conversaCom(bia.token, ana.id);
  expect(lista.map((m) => m.tipo)).toEqual(['localizacao', 'texto']);
  expect(lista[0]).toMatchObject({ texto: '[localização] Obra', localizacao: { latitude: -23.5, longitude: -46.6, nome: 'Obra' }, arquivo: null });
});
