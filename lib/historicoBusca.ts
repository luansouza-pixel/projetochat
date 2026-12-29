// Últimas buscas de produto em Novo orçamento (guardadas no navegador, por usuário).

/** Termo aparado no início, sem repetir (maiúsculas não contam), no máximo `max` */
export function lembrarBusca(lista: string[], termo: string, max = 8): string[] {
  const t = termo.trim();
  if (!t) return lista;
  return [t, ...lista.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, max);
}
