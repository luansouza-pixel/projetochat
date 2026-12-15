import { randomBytes, scrypt, timingSafeEqual } from 'crypto';

// Hash de senha com scrypt (nativo do Node, sem dependências).
// Formato salvo: scrypt$<salt base64>$<hash base64>
// O mesmo formato é gerado em prisma/seed.mjs.

const TAMANHO_CHAVE = 64;

function derivar(senha: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(senha, salt, TAMANHO_CHAVE, (erro, chave) => (erro ? reject(erro) : resolve(chave)));
  });
}

export async function gerarHashSenha(senha: string): Promise<string> {
  const salt = randomBytes(16);
  const chave = await derivar(senha, salt);
  return `scrypt$${salt.toString('base64')}$${chave.toString('base64')}`;
}

export async function conferirSenha(senha: string, hashSalvo: string): Promise<boolean> {
  const [algoritmo, saltB64, hashB64] = hashSalvo.split('$');
  if (algoritmo !== 'scrypt' || !saltB64 || !hashB64) return false;
  const esperado = Buffer.from(hashB64, 'base64');
  const chave = await derivar(senha, Buffer.from(saltB64, 'base64'));
  return esperado.length === chave.length && timingSafeEqual(esperado, chave);
}

export function validarForcaSenha(senha: unknown): string | null {
  if (typeof senha !== 'string' || senha.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (!/[A-Za-z]/.test(senha) || !/[0-9]/.test(senha)) return 'A senha precisa ter letras e números.';
  return null;
}
