import { ErroHttp, idDaRota, rota } from '../../../../lib/api';
import { resumoArquivo } from '../../../../lib/arquivos/acesso';
import { prisma } from '../../../../lib/prisma';
import { orcamentoResumo, valorDecimal, whereOrcamentosVisiveis } from '../../../../lib/orcamento/api';

// GET — orçamento com itens (preços e totais devolvidos pelo Sankhya), o PDF e o último erro ao gravar.
export default rota({
  GET: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) => {
      const o = await prisma.orcamento.findFirst({
        where: { AND: [{ id: idDaRota(req) }, whereOrcamentosVisiveis(ctx)] },
        include: {
          numeroAutorizado: { select: { nome: true, telefone: true, codParc: true } },
          itens: { orderBy: { ordem: 'asc' } },
          arquivo: true,
        },
      });
      if (!o) throw new ErroHttp(404, 'Orçamento não encontrado.');
      return {
        ...orcamentoResumo(o),
        telefoneInstalador: o.numeroAutorizado?.telefone ?? null,
        codParc: o.codParc ?? o.numeroAutorizado?.codParc ?? null,
        codEmp: o.codEmp,
        clienteTelefone: o.clienteTelefone,
        totalProdutos: valorDecimal(o.totalProdutos),
        enviadoEm: o.enviadoEm,
        conversaId: o.conversaId,
        erro: o.erro,
        arquivo: o.arquivo ? resumoArquivo(o.arquivo) : null,
        itens: o.itens.map((i) => ({
          codProd: i.codProd,
          descricao: i.descricao,
          unidade: i.unidade,
          quantidade: i.quantidade.toNumber(),
          precoUnitario: valorDecimal(i.precoUnitario),
          total: valorDecimal(i.total),
        })),
      };
    },
  },
});
