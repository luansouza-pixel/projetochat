import type { SituacaoOrcamento, StatusOrcamento } from '@prisma/client';

// Situação do orçamento para a equipe (Pendente, Atendido, Cancelado) e o número mostrado. Sem banco: usado também na tela.

/** Já é um orçamento de verdade (feito no painel ou gravado no Sankhya): pode ser enviado e marcado como atendido */
export const STATUS_PRONTOS: StatusOrcamento[] = ['SALVO', 'ENVIADO', 'CONVERTIDO'];

/** Nº do Sankhya quando existe; senão o do painel */
export const numeroOrcamento = (o: { id: number; nunota: number | null }) => o.nunota ?? o.id;

/** Convertido/cancelado no Sankhya vale mais do que a marca manual */
export function situacaoDoOrcamento(o: { status: StatusOrcamento; situacao: SituacaoOrcamento }): SituacaoOrcamento {
  if (o.status === 'CANCELADO' || o.status === 'EXPIRADO') return 'CANCELADO';
  if (o.status === 'CONVERTIDO') return 'ATENDIDO';
  return o.situacao;
}
