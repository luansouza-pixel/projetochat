// Chamadas à API a partir do navegador.
import { useCallback, useEffect, useState } from 'react';

export class ErroApi extends Error {
  /** `dados` = corpo da resposta de erro (ex.: a lista de problemas ao publicar um fluxo) */
  constructor(public status: number, mensagem: string, public dados?: unknown) {
    super(mensagem);
  }
}

export async function api<T = unknown>(url: string, opcoes: { metodo?: string; corpo?: unknown } = {}): Promise<T> {
  const resposta = await fetch(url, {
    method: opcoes.metodo || (opcoes.corpo ? 'POST' : 'GET'),
    headers: opcoes.corpo ? { 'Content-Type': 'application/json' } : undefined,
    body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
    credentials: 'same-origin',
  });

  if (resposta.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
    window.location.href = '/login';
  }

  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new ErroApi(resposta.status, dados.erro || `Erro ${resposta.status}`, dados);
  return dados as T;
}

/**
 * Carrega dados de uma URL. Passe null para não carregar.
 * intervaloMs > 0 faz polling (usado no chat até a fase de tempo real com SSE).
 */
export function useDados<T>(url: string | null, intervaloMs = 0) {
  // O estado guarda de qual URL os dados vieram; se a URL mudou, os dados antigos não são exibidos
  const [estado, setEstado] = useState<{ url: string | null; dados: T | null; erro: string | null }>({ url: null, dados: null, erro: null });
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!url) return;
    let ativo = true;
    const carregar = async () => {
      try {
        const dados = await api<T>(url);
        if (ativo) setEstado({ url, dados, erro: null });
      } catch (e) {
        if (ativo) setEstado((s) => ({ url, dados: s.url === url ? s.dados : null, erro: (e as Error).message }));
      }
    };
    carregar();
    const timer = intervaloMs > 0 ? setInterval(carregar, intervaloMs) : undefined;
    return () => {
      ativo = false;
      if (timer) clearInterval(timer);
    };
  }, [url, intervaloMs, versao]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  const setDados = useCallback((atualizar: (atual: T | null) => T | null) => {
    setEstado((s) => ({ ...s, dados: atualizar(s.dados) }));
  }, []);

  const doUrlAtual = estado.url === url;
  return {
    dados: doUrlAtual ? estado.dados : null,
    erro: doUrlAtual ? estado.erro : null,
    carregando: Boolean(url) && !doUrlAtual,
    recarregar,
    setDados,
  };
}

export function formatarHora(data: string | Date) {
  const d = new Date(data);
  const hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) {
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

/** Copia para a área de transferência, também sem HTTPS (rede interna), onde navigator.clipboard não existe */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // sem permissão: tenta do jeito antigo
  }
  const foco = document.activeElement as HTMLElement | null;
  const campo = document.createElement('textarea');
  campo.value = texto;
  campo.style.position = 'fixed';
  campo.style.opacity = '0';
  document.body.appendChild(campo);
  campo.select();
  const copiou = document.execCommand('copy');
  campo.remove();
  foco?.focus();
  return copiou;
}

export function formatarTelefone(numero: string) {
  const d = numero.replace(/\D/g, '');
  if (d.length === 13) return `+${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `+${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 8)}-${d.slice(8)}`;
  return numero;
}
