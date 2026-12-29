// Respostas rápidas do atendimento: digitar "/" no campo de mensagem abre a lista. Sem dependência do servidor.

export type RespostaRapida = { id: number; atalho: string; texto: string };

export const MSG_ATALHO = 'Use de 1 a 30 letras sem acento, números, hífen ou sublinhado no atalho, sem espaços.';

/** "/Prazo" → "prazo"; null = atalho inválido */
export function lerAtalho(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const atalho = valor.trim().replace(/^\//, '').toLowerCase();
  return /^[a-z0-9_-]{1,30}$/.test(atalho) ? atalho : null;
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Respostas para o que está no campo. null = o texto não é um comando "/" (a lista fica fechada). */
export function filtrarRespostas(campo: string, respostas: RespostaRapida[]): RespostaRapida[] | null {
  if (!/^\/\S*$/.test(campo)) return null;
  const termo = semAcento(campo.slice(1));
  const comeca = respostas.filter((r) => r.atalho.startsWith(termo));
  const contem = respostas.filter((r) => !r.atalho.startsWith(termo) && (r.atalho.includes(termo) || semAcento(r.texto).includes(termo)));
  return [...comeca, ...contem].slice(0, 8);
}
