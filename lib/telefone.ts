// Telefones são guardados só com dígitos e com DDI (ex.: 5511988887777).

/** Normaliza o que o usuário digitou. Devolve null se não parecer um telefone válido. */
export function normalizarTelefone(entrada: string): string | null {
  const digitos = (entrada || '').replace(/\D/g, '');
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) return digitos;
  if (digitos.length >= 8 && digitos.length <= 15 && !digitos.startsWith('55')) return digitos;
  return null;
}

/**
 * Chave de comparação. O WhatsApp pode entregar celulares brasileiros sem o nono dígito
 * (551188887777 para quem cadastrou 5511988887777), então a chave remove esse 9.
 */
export function chaveTelefone(telefone: string): string {
  if (telefone.length === 13 && telefone.startsWith('55') && telefone[4] === '9') {
    return telefone.slice(0, 4) + telefone.slice(5);
  }
  return telefone;
}

/** Para mostrar: +55 66 99999-0000 */
export function formatarTelefone(numero: string) {
  const d = numero.replace(/\D/g, '');
  if (d.length === 13) return `+${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `+${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 8)}-${d.slice(8)}`;
  return numero;
}
