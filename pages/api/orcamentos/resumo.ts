import { rota } from '../../../lib/api';
import { resumoDoMes } from '../../../lib/orcamento/api';

// GET — cartões da tela de Orçamentos (mês corrente, horário de Brasília).
export default rota({
  GET: {
    permissao: 'orcamentos.ver',
    executar: async (_req, ctx) => resumoDoMes(ctx, new Date()),
  },
});
