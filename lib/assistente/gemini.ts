// Chamada à API REST do Gemini (generateContent). A chave vai só no cabeçalho e nunca aparece em erros ou logs.

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const TEMPO_LIMITE_MS = 20000;

export class ErroGemini extends Error {
  constructor(public status: number) {
    super(`O Gemini respondeu HTTP ${status}.`);
    this.name = 'ErroGemini';
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RespostaGemini = any;

export async function chamarGemini(corpo: object, opcoes: { chave: string; modelo: string; fetchImpl?: typeof fetch; tempoLimiteMs?: number }): Promise<RespostaGemini> {
  const f = opcoes.fetchImpl ?? fetch;
  const r = await f(`${BASE}/${encodeURIComponent(opcoes.modelo)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': opcoes.chave },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(opcoes.tempoLimiteMs ?? TEMPO_LIMITE_MS),
  });
  if (!r.ok) throw new ErroGemini(r.status);
  return r.json();
}
