import type { Contexto } from './auth';
import { ErroHttp } from './api';
import { ehPermissaoValida } from './permissoes';

/**
 * Impede escalonamento de privilégio: ninguém pode criar perfil ou atribuir
 * a um usuário permissões que ele mesmo não tem.
 */
export function exigirSubconjunto(ctx: Contexto, permissoes: string[]) {
  const faltando = permissoes.filter((p) => !ehPermissaoValida(p) || !ctx.permissoes.has(p));
  if (faltando.length) {
    throw new ErroHttp(403, `Você não pode conceder permissões que não possui: ${faltando.join(', ')}`);
  }
}
