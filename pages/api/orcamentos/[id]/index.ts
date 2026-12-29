import { auditar, ErroHttp, idDaRota, rota } from '../../../../lib/api';
import { resumoArquivo } from '../../../../lib/arquivos/acesso';
import { prisma } from '../../../../lib/prisma';
import { lerSituacao, orcamentoResumo, valorDecimal, whereOrcamentosVisiveis } from '../../../../lib/orcamento/api';
import { STATUS_PRONTOS } from '../../../../lib/orcamento/situacao';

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
          criadoPor: { select: { nome: true } },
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
        tabelaNome: o.tabelaNome,
        criadoPor: o.criadoPor?.nome ?? null,
        atendidoEm: o.atendidoEm,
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
  // { situacao } — a equipe marca como atendido, reabre ou cancela (só no painel)
  PATCH: {
    permissao: 'orcamentos.ver',
    executar: async (req, ctx) => {
      const situacao = lerSituacao(req.body?.situacao);
      const o = await prisma.orcamento.findFirst({ where: { AND: [{ id: idDaRota(req) }, whereOrcamentosVisiveis(ctx)] } });
      if (!o) throw new ErroHttp(404, 'Orçamento não encontrado.');
      if (!STATUS_PRONTOS.includes(o.status) || o.status === 'CONVERTIDO') throw new ErroHttp(400, 'A situação deste orçamento não pode ser mudada.');
      if (situacao === 'CANCELADO' && o.status !== 'SALVO') throw new ErroHttp(400, 'Este orçamento está no Sankhya: cancele por lá.');
      await prisma.orcamento.update({ where: { id: o.id }, data: { situacao, atendidoEm: situacao === 'ATENDIDO' ? new Date() : null } });
      auditar(req, ctx, 'situacao', 'orcamento', String(o.id), { de: o.situacao, para: situacao });
      return { ok: true };
    },
  },
});
