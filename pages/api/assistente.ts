import { empresaDa, ErroHttp, rota } from '../../lib/api';
import { responderAssistente, type MensagemAssistente } from '../../lib/assistente/assistente';
import { permitirPedido } from '../../lib/assistente/limite';
import { consultarErp } from '../../lib/erp/consultar';

// POST { historico: [{ papel: 'usuario' | 'assistente', texto }] } — Assistente de produtos da tela de Mensagens.
// Nada é gravado: o navegador guarda a conversa e manda o histórico a cada pergunta.

const MAX_ITENS = 30;
const MAX_TEXTO = 500;
const LIMITE_PRODUTOS = 10;

function lerHistorico(valor: unknown): MensagemAssistente[] {
  const invalida = new ErroHttp(400, 'Mensagem inválida.');
  if (!Array.isArray(valor) || valor.length === 0 || valor.length > MAX_ITENS) throw invalida;
  const historico = valor.map((m) => {
    const { papel, texto } = (m ?? {}) as Record<string, unknown>;
    if ((papel !== 'usuario' && papel !== 'assistente') || typeof texto !== 'string') throw invalida;
    return { papel, texto: texto.slice(0, 4000) } as MensagemAssistente;
  });
  const ultima = historico[historico.length - 1];
  const texto = String((valor[valor.length - 1] as { texto: string }).texto).trim();
  if (ultima.papel !== 'usuario' || !texto) throw invalida;
  if (texto.length > MAX_TEXTO) throw new ErroHttp(400, `Mensagem muito longa (máx. ${MAX_TEXTO} caracteres).`);
  return historico;
}

export default rota({
  POST: {
    permissao: 'produtos.ver',
    executar: async (req, ctx) => {
      const historico = lerHistorico((req.body ?? {}).historico);
      if (!permitirPedido(ctx.usuario.id, Date.now())) throw new ErroHttp(429, 'Muitas perguntas seguidas. Espere um minuto.');
      const empresaId = empresaDa(ctx);
      return responderAssistente(historico, {
        consultar: async (busca) => {
          const { produtos, total, config } = await consultarErp(empresaId, busca, { limite: LIMITE_PRODUTOS });
          return { produtos, total, tabelas: config.tabelas };
        },
        chave: process.env.GEMINI_API_KEY || undefined,
        modelo: process.env.GEMINI_MODELO || 'gemini-flash-lite-latest',
      });
    },
  },
});
