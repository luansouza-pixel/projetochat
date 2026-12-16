import { lerNumero } from './mapear';
import { carregarRegistros, chamarServico } from './sankhya';
import { ErroErp, type ConfigErp, type CredenciaisErp } from './tipos';

// Orçamento no Sankhya: inclusão da nota (CACSP.incluirNota), leitura dos totais calculados pelo Sankhya
// e busca pela marca "FutureChat #<id>" (para não duplicar depois de uma falha no meio do caminho).
// Formato do incluirNota pela documentação pública do Sankhya: conferir no primeiro orçamento real (modo de teste).

const fuso = 'America/Sao_Paulo';
/** Data no formato do Sankhya (dd/mm/aaaa), no horário de Brasília */
export const dataSankhya = (d: Date) => new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);

const valor = (v: string | number) => ({ $: String(v) });

export type DadosNotaOrcamento = {
  codParc: number;
  codEmp: number;
  codVend: number | null;
  top: number;
  tipoNegociacao: number | null;
  natureza: number | null;
  centroResultado: number | null;
  observacao: string;
  itens: { codProd: number; quantidade: number; unidade: string | null }[];
};

/** Grava o orçamento. Sem VLRUNIT: o preço é a regra do Sankhya (tabela do parceiro e da TOP). */
export async function incluirNotaOrcamento(empresaId: number, config: ConfigErp, cred: CredenciaisErp, d: DadosNotaOrcamento): Promise<{ nunota: number }> {
  const cabecalho: Record<string, { $?: string }> = {
    NUNOTA: {},
    CODPARC: valor(d.codParc),
    CODEMP: valor(d.codEmp),
    CODTIPOPER: valor(d.top),
    TIPMOV: valor('P'),
    DTNEG: valor(dataSankhya(new Date())),
    OBSERVACAO: valor(d.observacao.slice(0, 4000)),
  };
  if (d.codVend) cabecalho.CODVEND = valor(d.codVend);
  if (d.tipoNegociacao) cabecalho.CODTIPVENDA = valor(d.tipoNegociacao);
  if (d.natureza) cabecalho.CODNAT = valor(d.natureza);
  if (d.centroResultado) cabecalho.CODCENCUS = valor(d.centroResultado);

  const item = d.itens.map((i) => {
    const linha: Record<string, { $?: string }> = { NUNOTA: {}, CODPROD: valor(i.codProd), QTDNEG: valor(i.quantidade) };
    if (i.unidade) linha.CODVOL = valor(i.unidade);
    return linha;
  });

  const corpo = (await chamarServico(empresaId, config, cred, 'CACSP.incluirNota', { nota: { cabecalho, itens: { INFORMARPRECO: 'False', item } } }, 'a gravação do orçamento')) as {
    pk?: { NUNOTA?: { $?: unknown } };
  } | null;
  const nunota = lerNumero(corpo?.pk?.NUNOTA?.$);
  if (!nunota || !Number.isInteger(nunota)) throw new ErroErp('O Sankhya não devolveu o número do orçamento (NUNOTA).');
  return { nunota };
}

/** Totais e preços que o Sankhya calculou para a nota */
export async function lerTotaisNota(
  empresaId: number,
  config: ConfigErp,
  cred: CredenciaisErp,
  nunota: number,
): Promise<{ totalProdutos: number; totalNota: number; itens: { codProd: number; precoUnitario: number; total: number }[] }> {
  const pk = [{ valor: nunota, tipo: 'I' as const }];
  const [cabecalho] = await carregarRegistros(empresaId, config, cred, 'CabecalhoNota', ['NUNOTA', 'VLRNOTA'], 'this.NUNOTA = ?', pk);
  const linhas = await carregarRegistros(empresaId, config, cred, 'ItemNota', ['NUNOTA', 'SEQUENCIA', 'CODPROD', 'VLRUNIT', 'VLRTOT'], 'this.NUNOTA = ?', pk);
  const itens = linhas.map((l) => ({ codProd: lerNumero(l.CODPROD) ?? 0, precoUnitario: lerNumero(l.VLRUNIT) ?? 0, total: lerNumero(l.VLRTOT) ?? 0 }));
  const totalProdutos = itens.reduce((s, i) => s + i.total, 0);
  const totalNota = lerNumero(cabecalho?.VLRNOTA) ?? totalProdutos;
  return { totalProdutos: Math.round(totalProdutos * 100) / 100, totalNota, itens };
}

const escaparRegex = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Nota já gravada com a marca (de ontem para cá), do mesmo parceiro e TOP; a marca exata, sem casar "#8" com "#80".
 * Parceiro e TOP evitam achar a nota de outra instalação do painel ligada ao mesmo Sankhya.
 */
export async function procurarNotaPorMarca(
  empresaId: number,
  config: ConfigErp,
  cred: CredenciaisErp,
  marca: string,
  filtro: { codParc: number; top: number },
): Promise<number | null> {
  const ontem = new Date(Date.now() - 24 * 3600 * 1000);
  const notas = await carregarRegistros(
    empresaId,
    config,
    cred,
    'CabecalhoNota',
    ['NUNOTA', 'OBSERVACAO'],
    'this.OBSERVACAO LIKE ? AND this.DTNEG >= ? AND this.CODPARC = ? AND this.CODTIPOPER = ?',
    [
      { valor: `%${marca}%`, tipo: 'S' },
      { valor: dataSankhya(ontem), tipo: 'D' },
      { valor: filtro.codParc, tipo: 'I' },
      { valor: filtro.top, tipo: 'I' },
    ],
  );
  const exata = new RegExp(`${escaparRegex(marca)}(?!\\d)`);
  const achada = notas.find((n) => n.OBSERVACAO && exata.test(n.OBSERVACAO));
  return achada ? lerNumero(achada.NUNOTA) : null;
}
