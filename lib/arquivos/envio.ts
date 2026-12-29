import type { Arquivo } from '@prisma/client';
import { empresaDa, ErroHttp, inteiroOpcional } from '../api';
import type { Contexto } from '../auth';
import { prisma } from '../prisma';

/**
 * Arquivo que o usuário pode anexar a uma mensagem: da empresa dele, enviado por ele e ainda não usado
 * (nem no chat com cliente nem no interno). Qualquer outro caso → 400 "Arquivo inválido.".
 */
export async function arquivoParaEnviar(ctx: Contexto, valor: unknown): Promise<Arquivo> {
  const invalido = new ErroHttp(400, 'Arquivo inválido.');
  let id: number | null | undefined;
  try {
    id = inteiroOpcional(valor, 'Arquivo');
  } catch {
    throw invalido;
  }
  if (!id) throw invalido;
  const arquivo = await prisma.arquivo.findFirst({
    where: { id, empresaId: empresaDa(ctx), enviadoPorId: ctx.usuario.id, mensagens: { none: {} }, mensagensInternas: { none: {} }, logosDe: { none: {} } },
  });
  if (!arquivo) throw invalido;
  return arquivo;
}
