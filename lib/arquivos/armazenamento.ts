import { randomUUID } from 'crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'fs/promises';
import path from 'path';
import type { Arquivo } from '@prisma/client';
import { prisma } from '../prisma';

// Fotos, áudios, vídeos e documentos do chat, guardados em disco sob PASTA_ARQUIVOS/<empresaId>/<uuid>.
// O nome original fica só no banco (tabela Arquivo). Trocar por S3 no futuro = trocar este módulo.

const DIA_MS = 24 * 3600 * 1000;
/** Arquivo no disco sem linha no banco só é apagado depois disso (pode estar sendo gravado) */
const CARENCIA_ORFAO_MS = 3600 * 1000;

export class ErroArquivoAusente extends Error {
  constructor() {
    super('Arquivo não encontrado.');
  }
}

export function pastaArquivos(): string {
  return path.resolve(process.env.PASTA_ARQUIVOS || path.join(process.cwd(), '.arquivos'));
}

/** Caminho no disco de um `Arquivo.caminho`. Recusa qualquer coisa fora de "<empresaId>/<uuid>". */
export function caminhoAbsoluto(caminho: string): string {
  if (!/^\d+\/[0-9a-f-]{36}$/.test(caminho)) throw new Error('Caminho de arquivo inválido');
  const base = pastaArquivos();
  const absoluto = path.resolve(base, caminho);
  if (!absoluto.startsWith(base + path.sep)) throw new Error('Caminho de arquivo inválido');
  return absoluto;
}

export async function salvarArquivo(d: {
  empresaId: number;
  dados: Buffer;
  nome: string;
  mime: string;
  enviadoPorId?: number | null;
}): Promise<Arquivo> {
  const caminho = `${d.empresaId}/${randomUUID()}`;
  const absoluto = caminhoAbsoluto(caminho);
  await mkdir(path.dirname(absoluto), { recursive: true });
  await writeFile(absoluto, d.dados);
  try {
    return await prisma.arquivo.create({
      data: {
        empresaId: d.empresaId,
        nome: d.nome.slice(0, 200) || 'arquivo',
        mime: d.mime,
        tamanho: d.dados.length,
        caminho,
        enviadoPorId: d.enviadoPorId ?? null,
      },
    });
  } catch (erro) {
    await rm(absoluto, { force: true });
    throw erro;
  }
}

export async function lerArquivo(a: { caminho: string }): Promise<Buffer> {
  try {
    return await readFile(caminhoAbsoluto(a.caminho));
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') throw new ErroArquivoAusente();
    throw erro;
  }
}

/**
 * Apaga (banco e disco) arquivos sem mensagem há mais de 24h e, no disco, arquivos que não têm mais
 * linha no banco (conversa, contato ou empresa apagados em cascata).
 */
export async function limparArquivos(agora: Date): Promise<{ removidos: number }> {
  let removidos = 0;

  const soltos = await prisma.arquivo.findMany({
    // Logo de instalador fica com o cadastro; PDF de orçamento fica guardado com o orçamento (reenviado em "Meus orçamentos" e aberto na tela)
    where: { criadoEm: { lt: new Date(agora.getTime() - DIA_MS) }, mensagens: { none: {} }, mensagensInternas: { none: {} }, orcamentos: { none: {} }, logosDe: { none: {} } },
    select: { id: true, caminho: true },
  });
  for (const a of soltos) {
    await prisma.arquivo.delete({ where: { id: a.id } }).catch(() => undefined);
    await rm(caminhoAbsoluto(a.caminho), { force: true });
    removidos++;
  }

  const base = pastaArquivos();
  const pastas = await readdir(base, { withFileTypes: true }).catch(() => []);
  for (const p of pastas) {
    if (!p.isDirectory() || !/^\d+$/.test(p.name)) continue;
    const nomes = await readdir(path.join(base, p.name)).catch(() => [] as string[]);
    if (!nomes.length) continue;
    const caminhos = nomes.map((n) => `${p.name}/${n}`);
    const conhecidos = new Set(
      (await prisma.arquivo.findMany({ where: { caminho: { in: caminhos } }, select: { caminho: true } })).map((a) => a.caminho),
    );
    for (const caminho of caminhos) {
      if (conhecidos.has(caminho) || !/^\d+\/[0-9a-f-]{36}$/.test(caminho)) continue;
      const absoluto = caminhoAbsoluto(caminho);
      const info = await stat(absoluto).catch(() => null);
      if (!info?.isFile() || agora.getTime() - info.mtimeMs < CARENCIA_ORFAO_MS) continue;
      await rm(absoluto, { force: true });
      removidos++;
    }
  }
  return { removidos };
}

const INTERVALO_LIMPEZA_MS = 3600 * 1000;

/** Limpeza de hora em hora (uma por processo). Chamado por instrumentation.ts. */
export function iniciarLimpezaArquivos() {
  const global = globalThis as unknown as { __limpezaArquivos?: NodeJS.Timeout };
  if (global.__limpezaArquivos) return;
  global.__limpezaArquivos = setInterval(() => {
    limparArquivos(new Date()).catch((erro) => console.error('[arquivos] falha na limpeza', (erro as Error).message));
  }, INTERVALO_LIMPEZA_MS);
}
