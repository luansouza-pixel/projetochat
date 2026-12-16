import type { Localizacao } from './whatsapp/tipos';

// Localização: utilitários puros, usados na tela e no servidor (sem dependências do servidor).

const MAX_TEXTO = 200;

const valida = (latitude: number, longitude: number) =>
  Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;

/**
 * "-23.5505, -46.6333" → coordenadas; null se não for um par. Separador: ponto-e-vírgula, vírgula seguida de
 * espaço, ou vírgula entre números com ponto decimal. "-23,5" é um número com vírgula decimal, não um par.
 */
export function lerCoordenadas(texto: string): { latitude: number; longitude: number } | null {
  const m = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*(;|,\s|,)\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(texto ?? '');
  if (!m) return null;
  if (m[2] === ',' && !(m[1].includes('.') && m[3].includes('.'))) return null;
  const latitude = Number(m[1]);
  const longitude = Number(m[3]);
  return valida(latitude, longitude) ? { latitude, longitude } : null;
}

/** Localização normalizada (nome/endereço aparados, até 200 caracteres) ou null se inválida */
export function localizacaoValida(v: unknown): Localizacao | null {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  const latitude = o?.latitude;
  const longitude = o?.longitude;
  if (typeof latitude !== 'number' || typeof longitude !== 'number' || !valida(latitude, longitude)) return null;
  const texto = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, MAX_TEXTO) : undefined);
  const nome = texto(o?.nome);
  const endereco = texto(o?.endereco);
  return { latitude, longitude, ...(nome ? { nome } : {}), ...(endereco ? { endereco } : {}) };
}

export function linkMapa(l: { latitude: number; longitude: number }): string {
  return `https://www.google.com/maps?q=${l.latitude},${l.longitude}`;
}
