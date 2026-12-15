import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

// Cifra simétrica (AES-256-GCM) para segredos guardados no banco: credenciais dos canais etc.
// A chave mestra fica no .env (CHAVE_MESTRA, 32 bytes em base64) e nunca vai para o banco.

const PREFIXO = 'enc:v1:';

function chaveMestra(): Buffer {
  const valor = process.env.CHAVE_MESTRA;
  const chave = valor ? Buffer.from(valor, 'base64') : null;
  if (!chave || chave.length !== 32) throw new Error('CHAVE_MESTRA ausente ou inválida no .env');
  return chave;
}

export function cifrar(texto: string): string {
  const iv = randomBytes(12);
  const cifra = createCipheriv('aes-256-gcm', chaveMestra(), iv);
  const dados = Buffer.concat([cifra.update(texto, 'utf8'), cifra.final()]);
  const tag = cifra.getAuthTag();
  return `${PREFIXO}${iv.toString('base64')}:${tag.toString('base64')}:${dados.toString('base64')}`;
}

/** Valores sem o prefixo são legados (gravados antes da cifra) e voltam como vieram. */
export function decifrar(valor: string): string {
  if (!valor.startsWith(PREFIXO)) return valor;
  const [iv, tag, dados] = valor.slice(PREFIXO.length).split(':');
  if (!iv || !tag || dados === undefined) throw new Error('Valor cifrado inválido');
  const decifra = createDecipheriv('aes-256-gcm', chaveMestra(), Buffer.from(iv, 'base64'));
  decifra.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decifra.update(Buffer.from(dados, 'base64')), decifra.final()]).toString('utf8');
}

/** HMAC-SHA256 (hex) com a chave mestra — para guardar códigos sem poder revertê-los. */
export function hmac(texto: string): string {
  return createHmac('sha256', chaveMestra()).update(texto).digest('hex');
}

/** Compara dois segredos sem vazar, pelo tempo de resposta, onde diferem nem o tamanho. */
export function iguaisSeguro(a: string, b: string): boolean {
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}
