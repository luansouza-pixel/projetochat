import { textoProduto, textoProdutos } from '../erp/mapear';
import type { ProdutoErp, TabelaPreco } from '../erp/tipos';
import type { ResultadoConsultaFluxo } from './motor';

// Resultado da consulta do passo "Consulta de produto": o mesmo no bot (servidor) e no simulador (navegador).

export function montarResultadoConsulta(produtos: ProdutoErp[], tabela: TabelaPreco | null, busca: string): ResultadoConsultaFluxo {
  return {
    texto: textoProdutos(produtos, tabela, busca),
    encontrou: produtos.length > 0,
    produtos: produtos.map((p) => ({ codigo: p.codigo, nome: p.nome, unidade: p.unidade, detalhe: textoProduto(p, tabela) })),
  };
}
