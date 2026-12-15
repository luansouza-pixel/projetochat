// Apoio às rotas /api/fluxos: leitura do corpo e formato das respostas.
import type { Fluxo, Prisma } from '@prisma/client';
import { ErroHttp } from '../api';
import { prisma } from '../prisma';
import { MAX_PASSOS } from './validar';

export const MAX_BYTES_RASCUNHO = 200 * 1024;
export const MSG_NAO_PUBLICADO = 'O fluxo tem problemas e não foi publicado.';

type FluxoBanco = Pick<Fluxo, 'id' | 'nome' | 'ativo' | 'versao' | 'publicadoEm' | 'rascunho' | 'definicao'>;

/** O que está em edição. Fluxo sem rascunho (anterior ao editor) edita a versão publicada. */
export function rascunhoDo(f: FluxoBanco): Prisma.JsonValue {
  return f.rascunho ?? f.definicao;
}

/** Há algo no rascunho que ainda não roda no WhatsApp. Os dois vêm do banco (JSONB), então a ordem das chaves é a mesma. */
export function temAlteracoes(f: FluxoBanco): boolean {
  return f.publicadoEm === null || JSON.stringify(rascunhoDo(f)) !== JSON.stringify(f.definicao);
}

export function fluxoResumo(f: FluxoBanco & { canais: { id: number; nome: string }[] }) {
  return { id: f.id, nome: f.nome, ativo: f.ativo, versao: f.versao, publicadoEm: f.publicadoEm, temAlteracoes: temAlteracoes(f), canais: f.canais };
}

export function fluxoCompleto(f: FluxoBanco) {
  return {
    id: f.id,
    nome: f.nome,
    ativo: f.ativo,
    versao: f.versao,
    publicadoEm: f.publicadoEm,
    temAlteracoes: temAlteracoes(f),
    rascunho: rascunhoDo(f),
    definicao: f.definicao,
  };
}

/** Rascunho só precisa ter a forma básica para ser salvo; a validação completa é ao publicar. */
export function lerRascunho(valor: unknown): Prisma.InputJsonObject {
  const passos = (valor as { passos?: unknown } | null)?.passos;
  if (!valor || typeof valor !== 'object' || Array.isArray(valor) || !Array.isArray(passos)) throw new ErroHttp(400, 'Rascunho inválido.');
  if (passos.length > MAX_PASSOS) throw new ErroHttp(400, `O fluxo pode ter no máximo ${MAX_PASSOS} passos.`);
  if (Buffer.byteLength(JSON.stringify(valor)) > MAX_BYTES_RASCUNHO) throw new ErroHttp(400, 'O fluxo ficou grande demais para salvar.');
  return valor as Prisma.InputJsonObject;
}

export async function carregarFluxo(empresaId: number, id: number) {
  const fluxo = await prisma.fluxo.findFirst({ where: { id, empresaId } });
  if (!fluxo) throw new ErroHttp(404, 'Fluxo não encontrado.');
  return fluxo;
}
