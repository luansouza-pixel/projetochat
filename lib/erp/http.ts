import { ErroConexaoErp, ErroErp } from './tipos';

// Chamada HTTP ao ERP com tempo limite e mensagens de erro que dizem o que conferir na tela.

export const TEMPO_LIMITE_ERP_MS = 15000;

export type RespostaErp = { status: number; corpo: unknown; texto: string };

export async function chamarErp(url: string, init: RequestInit & { rotulo?: string } = {}): Promise<RespostaErp> {
  let endereco: URL;
  try {
    endereco = new URL(url);
  } catch {
    throw new ErroErp(`Endereço inválido: ${url || '(vazio)'}`);
  }
  if (endereco.protocol !== 'http:' && endereco.protocol !== 'https:') throw new ErroErp('Use um endereço http:// ou https://.');

  let resposta: Response;
  try {
    resposta = await fetch(endereco, { ...init, signal: AbortSignal.timeout(TEMPO_LIMITE_ERP_MS), redirect: 'follow', cache: 'no-store' });
  } catch (e) {
    const erro = e as Error & { cause?: { code?: string } };
    if (erro.name === 'TimeoutError') throw new ErroConexaoErp(`O ERP não respondeu em ${TEMPO_LIMITE_ERP_MS / 1000} segundos (${endereco.host}).`);
    const codigo = erro.cause?.code;
    if (codigo === 'ENOTFOUND') throw new ErroConexaoErp(`Servidor não encontrado: ${endereco.host}. Confira o endereço.`);
    if (codigo === 'ECONNREFUSED') throw new ErroConexaoErp(`Conexão recusada por ${endereco.host}. O serviço está ligado nessa porta?`);
    throw new ErroConexaoErp(`Não foi possível conectar a ${endereco.host}${codigo ? ` (${codigo})` : ''}.`);
  }

  const texto = await resposta.text();
  let corpo: unknown = null;
  if (texto) {
    try {
      corpo = JSON.parse(texto);
    } catch {
      corpo = null;
    }
  }
  return { status: resposta.status, corpo, texto };
}

/** Trecho curto da resposta para mostrar no erro, sem despejar páginas inteiras */
export function trecho(texto: string, max = 200): string {
  const t = texto.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}
