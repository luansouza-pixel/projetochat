import { empresaDa, ErroHttp, rota } from '../../../lib/api';
import type { PassoMeusOrcamentos, PassoOrcamento } from '../../../lib/fluxo/tipos';
import { conduzirOrcamento } from '../../../lib/orcamento/conversa';

// POST { passo, texto?, variaveis, subestado, uf? } — passo de orçamento no simulador do editor de fluxo.
// simulacao: true → nada é gravado (nem no banco nem no Sankhya); só a busca de produtos consulta o ERP de verdade.
export default rota({
  POST: {
    permissao: 'config.fluxos',
    executar: async (req, ctx) => {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const passo = b.passo as PassoOrcamento | PassoMeusOrcamentos | null;
      if (!passo || typeof passo !== 'object' || (passo.tipo !== 'orcamento' && passo.tipo !== 'meus_orcamentos')) throw new ErroHttp(400, 'Passo de orçamento inválido.');
      const variaveis = b.variaveis && typeof b.variaveis === 'object' ? (b.variaveis as Record<string, string>) : {};
      const r = await conduzirOrcamento({
        conversaId: 0,
        empresaId: empresaDa(ctx),
        autorizado: { id: 0, nome: 'Instalador Teste', codParc: null, testador: true, filialId: null, vendedorId: null, uf: typeof b.uf === 'string' ? b.uf : null },
        passo,
        texto: typeof b.texto === 'string' ? b.texto : undefined,
        variaveis,
        subestado: b.subestado,
        agora: new Date(),
        simulacao: true,
      });
      return {
        saidas: r.saidas.map((s) => (typeof s === 'string' ? s : `[PDF] ${s.legenda}`)),
        subestado: r.subestado ?? null,
        fim: r.fim ?? null,
      };
    },
  },
});
