import { randomInt, timingSafeEqual } from 'crypto';
import { hmac } from '../cripto';

// Código de ativação: gerado no cadastro do número, mostrado uma vez ao vendedor,
// guardado só como HMAC (ligado ao id do número, para não servir em outro cadastro).

export function gerarCodigo(): string {
  return String(randomInt(0, 1000000)).padStart(6, '0');
}

export function hashCodigo(codigo: string, numeroAutorizadoId: number): string {
  return hmac(`${numeroAutorizadoId}:${codigo}`);
}

export function conferirCodigo(codigo: string, numeroAutorizadoId: number, hash: string): boolean {
  const esperado = Buffer.from(hash, 'hex');
  const recebido = Buffer.from(hashCodigo(codigo, numeroAutorizadoId), 'hex');
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}
