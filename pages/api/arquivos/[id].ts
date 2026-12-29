import { createReadStream } from 'fs';
import { stat } from 'fs/promises';
import { pipeline } from 'stream/promises';
import { ErroHttp, idDaRota, rota } from '../../../lib/api';
import { arquivoVisivel } from '../../../lib/arquivos/acesso';
import { caminhoAbsoluto } from '../../../lib/arquivos/armazenamento';

// GET /api/arquivos/[id] — abre o arquivo para quem tem acesso à conversa (lib/arquivos/acesso.ts).
// Só formatos seguros abrem no navegador; o resto é baixado. Nunca interpretado como página.
const INLINE = /^(image\/(jpeg|png|webp|gif)|audio\/[a-z0-9.+-]+|video\/mp4|application\/pdf)$/;

export default rota({
  GET: {
    permissao: ['atendimento.ver', 'interno.usar', 'orcamentos.ver', 'acesso.autorizados'],
    executar: async (req, ctx, res) => {
      const arquivo = await arquivoVisivel(ctx, idDaRota(req));
      const absoluto = caminhoAbsoluto(arquivo.caminho);
      const info = await stat(absoluto).catch(() => null);
      if (!info?.isFile()) throw new ErroHttp(404, 'Arquivo não encontrado.');

      const modo = INLINE.test(arquivo.mime) ? 'inline' : 'attachment';
      res.setHeader('Content-Type', arquivo.mime);
      res.setHeader('Content-Length', String(info.size));
      res.setHeader('Content-Disposition', `${modo}; filename*=UTF-8''${encodeURIComponent(arquivo.nome)}`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.status(200);
      await pipeline(createReadStream(absoluto), res);
    },
  },
});
