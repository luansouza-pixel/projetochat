import { empresaDa, rota } from '../../../lib/api';
import { consultarErp } from '../../../lib/erp/consultar';

// GET ?busca= — consulta ao vivo no ERP (com o cache curto da integração).
// A equipe (Novo orçamento, Ctrl + K) pede lista=completa; o simulador do fluxo usa o mesmo limite do WhatsApp.
const LIMITE_TELA = 30;

export default rota({
  GET: {
    permissao: ['produtos.ver', 'orcamentos.ver', 'config.fluxos', 'integracoes.gerenciar'],
    executar: async (req, ctx) => {
      const opcoes = req.query.lista === 'completa' ? { limite: LIMITE_TELA } : {};
      const { produtos, total, totalParcial, config, doCache } = await consultarErp(empresaDa(ctx), String(req.query.busca ?? ''), opcoes);
      return { produtos, total: total ?? produtos.length, totalParcial: Boolean(totalParcial), tabelas: config.tabelas, doCache: Boolean(doCache) };
    },
  },
});
