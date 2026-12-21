// Limite do assistente: 20 perguntas por minuto por usuário (em memória; protege a cota gratuita do Gemini e o ERP).

const JANELA_MS = 60_000;
const MAXIMO = 20;
const g = globalThis as unknown as { __limiteAssistente?: Map<number, number[]> };
const pedidos = (g.__limiteAssistente ??= new Map<number, number[]>());

/** true = pode perguntar (e conta o pedido); pedido recusado não conta */
export function permitirPedido(usuarioId: number, agora: number): boolean {
  const recentes = (pedidos.get(usuarioId) ?? []).filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= MAXIMO) {
    pedidos.set(usuarioId, recentes);
    return false;
  }
  recentes.push(agora);
  pedidos.set(usuarioId, recentes);
  return true;
}
