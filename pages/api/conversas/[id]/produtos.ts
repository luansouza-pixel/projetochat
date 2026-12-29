import { empresaDa, ErroHttp, exigir, idDaRota, rota } from '../../../../lib/api';
import { carregarConversa, numeroDaConversa } from '../../../../lib/conversas';
import { consultarErp } from '../../../../lib/erp/consultar';
import { tabelaDoEstado, textoProduto } from '../../../../lib/erp/mapear';
import { situacaoParceiro } from '../../../../lib/erp/parceiro';

const LIMITE = 15;
/** Tabela base mostrada ao cliente; a versão do estado (MT, PA…) sai da filial dele */
const TABELA_BASE = 'PSD';

export default rota({
  // GET ?busca= — produtos com o texto pronto para o atendente revisar e enviar nesta conversa
  GET: {
    permissao: 'produtos.ver',
    executar: async (req, ctx) => {
      exigir(ctx, 'atendimento.ver');
      const conversa = await carregarConversa(ctx, idDaRota(req));
      const { numero } = await numeroDaConversa(conversa);
      if (numero?.codParc && (await situacaoParceiro(empresaDa(ctx), numero.codParc)) === 'inativo') {
        throw new ErroHttp(400, 'Parceiro inativo ou bloqueado no Sankhya: dados do ERP não são enviados a ele.');
      }
      const { produtos, total, config } = await consultarErp(empresaDa(ctx), String(req.query.busca ?? ''), { limite: LIMITE });
      const tabela = config.tabelas.length ? tabelaDoEstado(config.tabelas, TABELA_BASE, numero?.filial?.uf) : null;
      return {
        tabela: tabela?.nome ?? null,
        total: total ?? produtos.length,
        produtos: produtos.map((p) => ({
          codigo: p.codigo,
          nome: p.nome,
          unidade: p.unidade,
          estoque: p.estoque,
          preco: tabela ? (p.precos[tabela.codigo] ?? null) : null,
          texto: textoProduto(p, tabela),
        })),
      };
    },
  },
});
