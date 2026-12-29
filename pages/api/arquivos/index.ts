import type { NextApiRequest } from 'next';
import { ErroHttp, rota } from '../../../lib/api';
import { LIMITE_UPLOAD, registrarUpload } from '../../../lib/arquivos/acesso';

// POST /api/arquivos[?voz=1] — corpo = bytes do arquivo; nome em X-Nome-Arquivo (encodeURIComponent).
// O arquivo fica "solto" (só quem subiu abre) até ser enviado numa mensagem; solto por mais de 24h é apagado.
export const config = { api: { bodyParser: false } };

/** Corpo acima disto: a conexão é cortada (não vale a pena ler tudo só para responder 413) */
const DESCARTE_MAXIMO = 8 * LIMITE_UPLOAD;

/**
 * Guarda até LIMITE_UPLOAD + 1 bytes (o excedente basta para recusar com 413). O resto é lido e descartado,
 * para o navegador receber a resposta com o motivo em vez de uma conexão cortada.
 */
async function lerCorpo(req: NextApiRequest): Promise<Buffer> {
  const partes: Buffer[] = [];
  let guardado = 0;
  let total = 0;
  for await (const parte of req as AsyncIterable<Buffer>) {
    const buf = Buffer.isBuffer(parte) ? parte : Buffer.from(parte);
    total += buf.length;
    if (guardado <= LIMITE_UPLOAD) {
      partes.push(buf);
      guardado += buf.length;
    }
    if (total > DESCARTE_MAXIMO) {
      req.destroy();
      break;
    }
  }
  return Buffer.concat(partes);
}

function nomeDoArquivo(req: NextApiRequest): string {
  const bruto = req.headers['x-nome-arquivo'];
  if (typeof bruto !== 'string' || !bruto) return 'arquivo';
  let nome: string;
  try {
    nome = decodeURIComponent(bruto);
  } catch {
    throw new ErroHttp(400, 'Nome de arquivo inválido.');
  }
  // Só o nome, sem pastas nem caracteres de controle
  nome = nome.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return nome.slice(0, 200) || 'arquivo';
}

export default rota({
  POST: {
    permissao: ['atendimento.responder', 'interno.usar', 'acesso.autorizados'],
    executar: async (req, ctx, res) => {
      const nome = nomeDoArquivo(req);
      const dados = await lerCorpo(req);
      const resumo = await registrarUpload(ctx, { dados, nome, voz: req.query.voz === '1' });
      res.status(201);
      return resumo;
    },
  },
});
