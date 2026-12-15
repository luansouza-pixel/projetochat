import { prisma } from '../prisma';
import { chaveTelefone } from '../telefone';

// Verificação de acesso feita na hora de enviar (fila de saída) e de assumir uma conversa.
// Complementa o recebimento: mesmo que alguém responda pelo painel, nada sai para número sem acesso.

export const MSG_SEM_CADASTRO = 'Número não cadastrado ou desativado: nada é enviado a ele.';
export const MSG_AGUARDANDO_CODIGO = 'O número ainda não ativou o acesso com o código: nada é enviado a ele até a ativação.';

/**
 * Motivo para não enviar nada ao telefone (null = pode enviar).
 * `textoDeAcesso`: pedido de código, código errado etc. — pode ir a quem está cadastrado e ainda não ativou.
 */
export async function motivoSemAcesso(empresaId: number, telefone: string, textoDeAcesso = false): Promise<string | null> {
  const [autorizado, config] = await Promise.all([
    prisma.numeroAutorizado.findUnique({
      where: { empresaId_telefoneChave: { empresaId, telefoneChave: chaveTelefone(telefone) } },
      select: { ativo: true, ativadoEm: true },
    }),
    prisma.configBot.findUnique({ where: { empresaId }, select: { exigirCodigoAtivacao: true } }),
  ]);
  if (!autorizado?.ativo) return MSG_SEM_CADASTRO;
  if (textoDeAcesso) return null;
  if ((config?.exigirCodigoAtivacao ?? true) && !autorizado.ativadoEm) return MSG_AGUARDANDO_CODIGO;
  return null;
}
