import { empresaDa, ErroHttp, rota } from '../../../lib/api';
import { codigoDeFoto, imagemDoProduto } from '../../../lib/erp/imagem';

// GET ?codigo= — foto do produto no ERP. 204 quando não há foto ou o ERP não respondeu (a tela mostra o ícone).
export default rota({
  GET: {
    permissao: ['produtos.ver', 'orcamentos.ver', 'integracoes.gerenciar'],
    executar: async (req, ctx, res) => {
      const codigo = String(req.query.codigo ?? '');
      if (!codigoDeFoto(codigo)) throw new ErroHttp(400, 'Código inválido.');
      let falhou = false;
      const imagem = await imagemDoProduto(empresaDa(ctx), codigo).catch(() => {
        falhou = true;
        return null;
      });
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', falhou ? 'no-store' : `private, max-age=${imagem ? 86400 : 3600}`);
      if (!imagem) return void res.status(204).end();
      res.setHeader('Content-Type', imagem.mime);
      res.setHeader('Content-Length', String(imagem.dados.length));
      res.status(200).end(imagem.dados);
    },
  },
});
