import { empresaDa, rota } from '../../../lib/api';
import { consultarErp } from '../../../lib/erp/consultar';

// GET ?busca= — consulta ao vivo no ERP (com o cache curto da integração).
// Usada pela tela de Estoque e pelo simulador do fluxo.
export default rota({
  GET: {
    permissao: ['produtos.ver', 'config.fluxos', 'integracoes.gerenciar'],
    executar: async (req, ctx) => {
      const { produtos, config, doCache } = await consultarErp(empresaDa(ctx), String(req.query.busca ?? ''));
      return { produtos, tabelas: config.tabelas, doCache: Boolean(doCache) };
    },
  },
});
