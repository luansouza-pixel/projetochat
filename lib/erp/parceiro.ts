import { decifrarCredenciais } from './consultar';
import { lerConfig } from './mapear';
import { carregarRegistros } from './sankhya';
import type { ConfigErp, CredenciaisErp } from './tipos';
import { prisma } from '../prisma';

// Instalador com cadastro ligado ao Sankhya (NumeroAutorizado.codParc): antes de mostrar qualquer dado
// do ERP, o parceiro precisa estar ativo e sem bloqueio no Sankhya (spec, meta 10).

/**
 * ativo / inativo (inativo, bloqueado ou não encontrado) / desconhecido (o Sankhya não respondeu)
 * / sem_verificacao (a integração não é Sankhya ou está desligada: não há o que conferir)
 */
export type SituacaoParceiro = 'ativo' | 'inativo' | 'desconhecido' | 'sem_verificacao';

const DEZ_MINUTOS_MS = 10 * 60 * 1000;
type Guardado = { situacao: 'ativo' | 'inativo'; ate: number };
const g = globalThis as unknown as { __parceirosSankhya?: Map<string, Guardado> };
const cache = (g.__parceirosSankhya ??= new Map());

export function limparCacheParceiros(empresaId?: number) {
  if (empresaId === undefined) cache.clear();
  else for (const chave of cache.keys()) if (chave.startsWith(`${empresaId}:`)) cache.delete(chave);
}

/**
 * Pergunta ao Sankhya (Parceiro: ATIVO e BLOQUEAR). Só ativo/inativo ficam guardados por 10 minutos.
 * semCache: pergunta mesmo com resposta guardada (o Confirmar do orçamento usa).
 */
export async function situacaoParceiroSankhya(
  empresaId: number,
  config: ConfigErp,
  cred: CredenciaisErp,
  codParc: number,
  opcoes: { semCache?: boolean } = {},
): Promise<'ativo' | 'inativo' | 'desconhecido'> {
  const chave = `${empresaId}:${codParc}`;
  const guardado = cache.get(chave);
  if (!opcoes.semCache && guardado && guardado.ate > Date.now()) return guardado.situacao;
  try {
    const [parceiro] = await carregarRegistros(empresaId, config, cred, 'Parceiro', ['CODPARC', 'ATIVO', 'BLOQUEAR'], 'this.CODPARC = ?', [{ valor: codParc, tipo: 'I' }]);
    const situacao = parceiro && parceiro.ATIVO === 'S' && parceiro.BLOQUEAR !== 'S' ? 'ativo' : 'inativo';
    cache.set(chave, { situacao, ate: Date.now() + DEZ_MINUTOS_MS });
    return situacao;
  } catch (e) {
    console.error('[erp] situação do parceiro no Sankhya:', (e as Error).message);
    return 'desconhecido';
  }
}

/** Situação do parceiro pela integração gravada da empresa */
export async function situacaoParceiro(empresaId: number, codParc: number, opcoes: { semCache?: boolean } = {}): Promise<SituacaoParceiro> {
  const integracao = await prisma.integracaoErp.findUnique({ where: { empresaId } });
  if (!integracao || !integracao.ativo || integracao.tipo !== 'SANKHYA') return 'sem_verificacao';
  return situacaoParceiroSankhya(empresaId, lerConfig(integracao.config), decifrarCredenciais(integracao.credenciais), codParc, opcoes);
}
