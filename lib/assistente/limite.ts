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

// Limite do assistente no WhatsApp: 10 mensagens por minuto por número autorizado, com um só aviso por minuto.

const MAXIMO_WHATSAPP = 10;
type UsoWhatsApp = { recentes: number[]; avisadoEm: number | null };
const w = globalThis as unknown as { __limiteWhatsApp?: Map<number, UsoWhatsApp> };
const usoWhatsApp = (w.__limiteWhatsApp ??= new Map<number, UsoWhatsApp>());

/** sim = responde (e conta a mensagem); avisar = passou do limite agora; calar = já foi avisado */
export function permitirMensagem(numeroId: number, agora: number): 'sim' | 'avisar' | 'calar' {
  const uso = usoWhatsApp.get(numeroId) ?? { recentes: [], avisadoEm: null };
  usoWhatsApp.set(numeroId, uso);
  uso.recentes = uso.recentes.filter((t) => agora - t < JANELA_MS);
  if (uso.recentes.length < MAXIMO_WHATSAPP) {
    uso.recentes.push(agora);
    return 'sim';
  }
  if (uso.avisadoEm !== null && agora - uso.avisadoEm < JANELA_MS) return 'calar';
  uso.avisadoEm = agora;
  return 'avisar';
}
