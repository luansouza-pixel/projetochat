import { ErroHttp, rota } from '../../../lib/api';
import { interpretarMensagem, MAX_FALAS } from '../../../lib/assistente/interpretar';
import { permitirPedido } from '../../../lib/assistente/limite';

// POST { falas: string[] } — o que a IA entende no passo "Assistente de IA", para o simulador do editor de fluxo.
// Nada é gravado; a chave do Gemini fica no servidor.

const MAX_TEXTO = 500;

export default rota({
  POST: {
    permissao: 'config.fluxos',
    executar: async (req, ctx) => {
      const falas: unknown = (req.body ?? {}).falas;
      const valida = Array.isArray(falas) && falas.length > 0 && falas.length <= MAX_FALAS && falas.every((f) => typeof f === 'string' && f.trim() && f.length <= MAX_TEXTO);
      if (!valida) throw new ErroHttp(400, 'Mensagem inválida.');
      if (!permitirPedido(ctx.usuario.id, Date.now())) throw new ErroHttp(429, 'Muitas perguntas seguidas. Espere um minuto.');
      return interpretarMensagem(falas as string[], { chave: process.env.GEMINI_API_KEY || undefined, modelo: process.env.GEMINI_MODELO || undefined });
    },
  },
});
