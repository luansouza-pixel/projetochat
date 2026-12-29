import { chaveTelefone } from '../telefone';
import type { MensagemEntrada } from './tipos';

// Quem escreveu para o canal QR Code sem estar em Números autorizados.
// O WhatsApp de testes costuma ser um número pessoal: as mensagens ficam só na memória do painel
// (nunca no banco nem em disco), a pessoa não recebe resposta e a lista mostra apenas nome e telefone.
// O texto só entra no atendimento quando alguém com permissão cadastra o número.

const VALIDADE_MS = 24 * 3600_000;
const MAX_MENSAGENS = 20;
const MAX_NUMEROS = 100;

type Espera = { empresaId: number; canalId: number; telefone: string; nome: string | null; mensagens: MensagemEntrada[] };
type Memoria = { esperas: Map<string, Espera>; ignorados: Set<string> };

// globalThis: o recarregamento do `next dev` e as rotas da API usam a mesma lista
const memoria: Memoria = ((globalThis as unknown as { __naoCadastrados?: Memoria }).__naoCadastrados ??= { esperas: new Map(), ignorados: new Set() });

const chave = (canalId: number, telefone: string) => `${canalId}:${chaveTelefone(telefone)}`;
const ultimaDe = (e: Espera) => e.mensagens[e.mensagens.length - 1].recebidaEm;

function limparVencidas(agora: Date) {
  for (const [k, e] of memoria.esperas) if (agora.getTime() - ultimaDe(e).getTime() > VALIDADE_MS) memoria.esperas.delete(k);
}

export function guardarNaoCadastrado(canal: { id: number; empresaId: number }, msg: MensagemEntrada) {
  const k = chave(canal.id, msg.de);
  if (memoria.ignorados.has(k)) return;
  const atual = memoria.esperas.get(k);
  if (atual?.mensagens.some((m) => m.wamid === msg.wamid)) return;
  // Sai e entra de novo: o Map fica em ordem de última mensagem, e o limite descarta o mais antigo
  memoria.esperas.delete(k);
  memoria.esperas.set(k, {
    empresaId: canal.empresaId,
    canalId: canal.id,
    telefone: msg.de,
    nome: msg.nomePerfil?.trim().slice(0, 150) || atual?.nome || null,
    mensagens: [...(atual?.mensagens ?? []), msg].slice(-MAX_MENSAGENS),
  });
  if (memoria.esperas.size > MAX_NUMEROS) memoria.esperas.delete(memoria.esperas.keys().next().value!);
}

/** Mais recentes primeiro. Sem o texto das mensagens. */
export function listarNaoCadastrados(empresaId: number, agora: Date) {
  limparVencidas(agora);
  return [...memoria.esperas.values()]
    .filter((e) => e.empresaId === empresaId)
    .map((e) => ({ canalId: e.canalId, telefone: e.telefone, nome: e.nome, quantidade: e.mensagens.length, ultimaEm: ultimaDe(e) }))
    .reverse();
}

export function verNaoCadastrado(empresaId: number, canalId: number, telefone: string, agora: Date): Espera | null {
  limparVencidas(agora);
  const e = memoria.esperas.get(chave(canalId, telefone));
  return e?.empresaId === empresaId ? e : null;
}

export function esquecerNaoCadastrado(canalId: number, telefone: string) {
  memoria.esperas.delete(chave(canalId, telefone));
}

/** Some da lista e não volta até o painel ser reiniciado */
export function ignorarNaoCadastrado(canalId: number, telefone: string) {
  esquecerNaoCadastrado(canalId, telefone);
  memoria.ignorados.add(chave(canalId, telefone));
}

/** Testes */
export function esquecerTudo() {
  memoria.esperas.clear();
  memoria.ignorados.clear();
}
