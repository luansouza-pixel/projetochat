import { configPadrao, ErroErp, ORCAMENTO_PADRAO, type ConfigErp, type ConfigOrcamento, type EstoqueFilial, type LeituraSankhya, type ProdutoErp, type TabelaPreco } from './tipos';

// Funções puras da integração com o ERP: leitura da configuração, limpeza do texto buscado,
// conversão da resposta (REST ou Sankhya) em ProdutoErp e o texto enviado no WhatsApp.

const CODIGO_TABELA = /^[A-Z0-9_]{1,20}$/;

/** Lê um caminho com pontos (a.b.0.c) dentro de um objeto; vazio devolve o próprio objeto */
export function pegarCaminho(obj: unknown, caminho: string): unknown {
  if (!caminho.trim()) return obj;
  let atual: unknown = obj;
  for (const parte of caminho.split('.').map((p) => p.trim()).filter(Boolean)) {
    if (atual === null || typeof atual !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(atual, parte)) return undefined;
    atual = (atual as Record<string, unknown>)[parte];
  }
  return atual;
}

/** Número do ERP: aceita 189.9, "189.90", "189,90", "1.234,56" e "R$ 1.234,56" */
export function lerNumero(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== 'string') return null;
  let t = valor.replace(/[^\d,.-]/g, '');
  if (!t || !/\d/.test(t)) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function textoOuNulo(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  const t = String(valor).trim();
  return t || null;
}

/** Texto procurado: sem espaços sobrando, até 60 caracteres. Vazio é erro. */
export function limparBusca(texto: string): string {
  const t = texto.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!t) throw new ErroErp('Informe o código ou o nome do produto.');
  return t;
}

/**
 * Texto procurado para entrar numa consulta SQL: só letras, números, espaço e - . / , em maiúsculas.
 * Aspas e qualquer outro símbolo são retirados — o texto nunca fecha a string do SQL.
 */
export function buscaParaSql(texto: string): string {
  const t = limparBusca(texto)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 \-./]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[A-Z0-9]/.test(t)) throw new ErroErp('Use letras e números para buscar o produto.');
  return t;
}

const LIGACAO = new Set(['DE', 'DO', 'DA', 'DOS', 'DAS', 'COM', 'PARA', 'E']);

/**
 * Palavras procuradas no nome, cada uma num LIKE próprio (parâmetro, nunca dentro do SQL): "cabo de 2x1,5" → CABO, 2X1.5.
 * Decimal sai com ponto e sem "mm" ("1,5mm" precisa achar "1,50MM"); quem consulta procura também com vírgula (o cadastro mistura "2X1,00MM" e "2X1.50MM").
 */
export function palavrasDaBusca(texto: string): string[] {
  const palavras = limparBusca(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 \-./,]/g, '')
    .split(' ')
    .map((p) => p.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '').replace(/(\d),(?=\d)/g, '$1.').replace(/(\d\.\d+)MM2?$/, '$1'))
    .filter(Boolean);
  if (!palavras.length) throw new ErroErp('Use letras e números para buscar o produto.');
  const semLigacao = palavras.filter((p) => !LIGACAO.has(p));
  return semLigacao.length ? semLigacao : palavras;
}

/** Jeitos de escrever a mesma palavra no cadastro: decimal com ponto ou vírgula; "4MM" também como "4,00MM" */
export function formasDaPalavra(palavra: string): string[] {
  if (/\d\.\d/.test(palavra)) return [palavra, palavra.replace(/(\d)\.(?=\d)/g, '$1,')];
  const inteiro = /^(.*\d)MM2?$/.exec(palavra)?.[1];
  return inteiro ? [palavra, `${inteiro},0`, `${inteiro}.0`] : [palavra];
}

export function lerTipo(valor: unknown): 'SANKHYA' | 'REST' {
  if (valor === 'SANKHYA' || valor === 'REST') return valor;
  throw new ErroErp('Tipo de integração inválido.');
}

const cortar = (v: unknown, max: number, padrao: string) => (typeof v === 'string' ? v.slice(0, max) : padrao);

/** Configuração gravada (ou enviada pela tela) completada com os valores padrão e validada */
export function lerConfig(valor: unknown): ConfigErp {
  const padrao = configPadrao();
  const v = (valor && typeof valor === 'object' ? valor : {}) as Partial<ConfigErp>;

  let tabelas: TabelaPreco[] = padrao.tabelas;
  if (Array.isArray(v.tabelas)) {
    tabelas = v.tabelas
      .filter((t) => t && typeof t === 'object')
      .map((t) => {
        const tabela: TabelaPreco = { codigo: String(t.codigo ?? '').trim().toUpperCase(), nome: String(t.nome ?? '').trim().slice(0, 40) };
        const codTab = Number(t.codTab);
        if (Number.isInteger(codTab) && codTab > 0) tabela.codTab = codTab;
        const uf = String(t.uf ?? '').trim().toUpperCase();
        if (uf) tabela.uf = uf;
        const variacaoDe = String(t.variacaoDe ?? '').trim().toUpperCase();
        if (variacaoDe) tabela.variacaoDe = variacaoDe;
        return tabela;
      });
    if (!tabelas.length) throw new ErroErp('Cadastre pelo menos uma tabela de preço.');
    if (tabelas.length > 10) throw new ErroErp('No máximo 10 tabelas de preço.');
    const vistos = new Set<string>();
    for (const t of tabelas) {
      if (!CODIGO_TABELA.test(t.codigo)) throw new ErroErp(`Código de tabela inválido: "${t.codigo}" (use letras, números e _).`);
      if (vistos.has(t.codigo)) throw new ErroErp(`Tabela de preço repetida: ${t.codigo}.`);
      if (!t.nome) t.nome = t.codigo;
      vistos.add(t.codigo);
      if (t.uf && !/^[A-Z]{2}$/.test(t.uf)) throw new ErroErp(`Estado inválido na tabela ${t.codigo}: use a sigla (ex.: MT).`);
    }
    for (const t of tabelas) {
      if (!t.variacaoDe) continue;
      const principal = tabelas.find((x) => x.codigo === t.variacaoDe);
      if (!principal || principal === t || principal.variacaoDe) throw new ErroErp(`A tabela ${t.codigo} precisa ser versão de uma tabela principal da lista.`);
    }
  }

  const r = (v.rest ?? {}) as Partial<ConfigErp['rest']>;
  const campos = (r.campos ?? {}) as Partial<ConfigErp['rest']['campos']>;
  const precos: Record<string, string> = {};
  for (const t of tabelas) precos[t.codigo] = cortar(r.precos?.[t.codigo], 200, padrao.rest.precos[t.codigo] ?? '');
  const autenticacoes = ['nenhuma', 'bearer', 'basic', 'cabecalho'] as const;

  const s = (v.sankhya ?? {}) as Partial<ConfigErp['sankhya']>;
  const modos = ['gateway', 'oauth', 'direto'] as const;
  const leituras: LeituraSankhya[] = ['auto', 'sql', 'servicos'];
  const filiais = Array.isArray(s.filiais) ? [...new Set(s.filiais.map((x) => String(x).trim()).filter((x) => /^\d{1,6}$/.test(x)))].slice(0, 50) : [];

  const inteiro = (x: unknown, min: number, max: number, padraoN: number) => {
    const n = Number(x);
    return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : padraoN;
  };

  return {
    tabelas,
    cacheMinutos: inteiro(v.cacheMinutos, 0, 60, padrao.cacheMinutos),
    maxResultados: inteiro(v.maxResultados, 1, 10, padrao.maxResultados),
    rest: {
      url: cortar(r.url, 500, '').trim(),
      metodo: r.metodo === 'POST' ? 'POST' : 'GET',
      corpo: cortar(r.corpo, 2000, ''),
      autenticacao: autenticacoes.includes(r.autenticacao as never) ? (r.autenticacao as ConfigErp['rest']['autenticacao']) : 'nenhuma',
      cabecalhoNome: cortar(r.cabecalhoNome, 60, padrao.rest.cabecalhoNome).trim(),
      caminhoLista: cortar(r.caminhoLista, 200, '').trim(),
      campos: {
        codigo: cortar(campos.codigo, 200, padrao.rest.campos.codigo).trim(),
        nome: cortar(campos.nome, 200, padrao.rest.campos.nome).trim(),
        unidade: cortar(campos.unidade, 200, '').trim(),
        estoque: cortar(campos.estoque, 200, padrao.rest.campos.estoque).trim(),
      },
      precos,
    },
    sankhya: {
      modo: modos.includes(s.modo as never) ? (s.modo as ConfigErp['sankhya']['modo']) : 'gateway',
      url: cortar(s.url, 500, '').trim(),
      sql: cortar(s.sql, 10000, padrao.sankhya.sql),
      leitura: leituras.includes(s.leitura as LeituraSankhya) ? (s.leitura as LeituraSankhya) : 'auto',
      filiais,
      orcamento: lerOrcamento(s.orcamento),
    },
  };
}

/** Código do Sankhya (TOP, CODNAT, CODEMP...): inteiro positivo, senão null */
const codigoSankhya = (x: unknown): number | null => {
  const n = typeof x === 'string' && x.trim() ? Number(x) : x;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n < 1e10 ? n : null;
};

function lerOrcamento(valor: unknown): ConfigOrcamento {
  const o = (valor && typeof valor === 'object' ? valor : {}) as Record<string, unknown>;
  const validade = codigoSankhya(o.validadeDias);
  return {
    topOrcamento: codigoSankhya(o.topOrcamento),
    topTeste: codigoSankhya(o.topTeste),
    modoTeste: typeof o.modoTeste === 'boolean' ? o.modoTeste : ORCAMENTO_PADRAO.modoTeste,
    tipoNegociacao: codigoSankhya(o.tipoNegociacao),
    natureza: codigoSankhya(o.natureza),
    centroResultado: codigoSankhya(o.centroResultado),
    validadeDias: validade !== null && validade <= 90 ? validade : ORCAMENTO_PADRAO.validadeDias,
    empresaPadrao: codigoSankhya(o.empresaPadrao),
  };
}

/** Itens da resposta REST → produtos, pelo mapeamento da tela */
export function mapearRest(resposta: unknown, config: ConfigErp): ProdutoErp[] {
  const lista = pegarCaminho(resposta, config.rest.caminhoLista);
  if (!Array.isArray(lista)) {
    throw new ErroErp(
      config.rest.caminhoLista
        ? `A resposta não tem uma lista em "${config.rest.caminhoLista}".`
        : 'A resposta não é uma lista. Informe o caminho até a lista de produtos (ex.: data.itens).',
    );
  }
  const { campos, precos } = config.rest;
  return lista.flatMap((item): ProdutoErp[] => {
    const codigo = textoOuNulo(pegarCaminho(item, campos.codigo));
    if (!codigo) return [];
    const p: ProdutoErp = {
      codigo,
      nome: textoOuNulo(pegarCaminho(item, campos.nome)) ?? codigo,
      unidade: campos.unidade ? textoOuNulo(pegarCaminho(item, campos.unidade)) : null,
      estoque: lerNumero(pegarCaminho(item, campos.estoque)),
      precos: {},
      estoquePorFilial: [],
    };
    for (const t of config.tabelas) p.precos[t.codigo] = precos[t.codigo] ? lerNumero(pegarCaminho(item, precos[t.codigo])) : null;
    return [p];
  });
}

/** Nome da filial no painel pelo CODEMP; sem filial com esse código: "Empresa <CODEMP>" */
export const nomeFilial = (codigo: string, nomes: Record<string, string>) => nomes[codigo] || `Empresa ${codigo}`;

/**
 * Linhas do DbExplorerSP.executeQuery → produtos, pelos nomes das colunas.
 * ESTOQUE_<CODEMP> vira estoque por filial (só as filiais exibidas, quando a configuração lista alguma).
 */
export function mapearSankhya(colunas: string[], linhas: unknown[][], config: ConfigErp, nomesFiliais: Record<string, string> = {}): ProdutoErp[] {
  const indice = new Map(colunas.map((c, i) => [c.trim().toUpperCase(), i]));
  if (!indice.has('CODIGO')) throw new ErroErp('A consulta precisa devolver a coluna CODIGO (use "AS CODIGO").');
  const valor = (linha: unknown[], coluna: string) => {
    const i = indice.get(coluna);
    return i === undefined ? undefined : linha[i];
  };
  const exibidas = config.sankhya.filiais;
  const colunasFilial = [...indice.keys()]
    .map((c) => /^ESTOQUE_(\d{1,6})$/.exec(c)?.[1])
    .filter((c): c is string => Boolean(c) && (!exibidas.length || exibidas.includes(c!)));
  return linhas.flatMap((linha): ProdutoErp[] => {
    const codigo = textoOuNulo(valor(linha, 'CODIGO'));
    if (!codigo) return [];
    const estoquePorFilial: EstoqueFilial[] = colunasFilial.flatMap((cod) => {
      const quantidade = lerNumero(valor(linha, `ESTOQUE_${cod}`));
      return quantidade === null ? [] : [{ codigo: cod, nome: nomeFilial(cod, nomesFiliais), quantidade }];
    });
    const total = indice.has('ESTOQUE') ? lerNumero(valor(linha, 'ESTOQUE')) : estoquePorFilial.length ? estoquePorFilial.reduce((s, f) => s + f.quantidade, 0) : null;
    const p: ProdutoErp = {
      codigo,
      nome: textoOuNulo(valor(linha, 'NOME')) ?? codigo,
      unidade: textoOuNulo(valor(linha, 'UNIDADE')),
      estoque: total,
      precos: {},
      estoquePorFilial,
    };
    for (const t of config.tabelas) p.precos[t.codigo] = lerNumero(valor(linha, `PRECO_${t.codigo}`));
    return [p];
  });
}

/** Código igual ao procurado primeiro, depois quem tem saldo, saldo não informado e sem saldo; empate mantém a ordem recebida */
export function ordenarProdutos<T extends { codigo: string; estoque: number | null }>(produtos: T[], busca: string): T[] {
  const alvo = busca.trim().toUpperCase();
  const peso = (p: T) => (p.codigo.toUpperCase() === alvo ? 0 : p.estoque === null ? 2 : p.estoque > 0 ? 1 : 3);
  return [...produtos].sort((a, b) => peso(a) - peso(b));
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const quantidade = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });

export const formatarMoeda = (n: number) => moeda.format(n).replace(/ /g, ' ');
export const formatarQuantidade = (n: number) => quantidade.format(n);

/**
 * Tabela que vale para o cliente: a versão da tabela escolhida no estado da filial dele.
 * null = não dá para saber o preço certo (sem estado, ou estado sem tabela). Tabelas sem estado valem para todos.
 */
export function tabelaDoEstado(tabelas: TabelaPreco[], codigo: string, uf: string | null | undefined): TabelaPreco | null {
  const escolhida = tabelas.find((t) => t.codigo === codigo) ?? tabelas[0];
  const principal = escolhida.variacaoDe ?? escolhida.codigo;
  const versoes = tabelas.filter((t) => t.codigo === principal || t.variacaoDe === principal);
  if (!versoes.some((t) => t.uf)) return escolhida;
  const estado = uf?.trim().toUpperCase();
  return (estado && versoes.find((t) => t.uf === estado)) || null;
}

/** Texto do WhatsApp com os produtos encontrados, mostrando o preço de uma tabela */
export function textoProdutos(produtos: ProdutoErp[], tabela: TabelaPreco | null, busca: string): string {
  if (!produtos.length) return `Não encontrei produto para "${busca}". Confira o código ou tente outra parte do nome.`;
  const linhas = produtos.map((p) => textoProduto(p, tabela));
  const titulo = produtos.length === 1 ? 'Encontrei este produto:' : `Encontrei ${produtos.length} produtos:`;
  return `${titulo}\n\n${linhas.join('\n\n')}`;
}

/** Bloco de um produto no WhatsApp (tabela null = sem preço, só estoque): nome, preço de referência da tabela e disponível (por filial, quando houver) */
export function textoProduto(p: ProdutoErp, tabela: TabelaPreco | null): string {
  const unidade = p.unidade ? ` / ${p.unidade}` : '';
  const preco = tabela ? p.precos[tabela.codigo] : null;
  const qtd = (n: number | null) => (n === null ? 'consulte' : n > 0 ? `${formatarQuantidade(n)}${p.unidade ? ` ${p.unidade}` : ''}` : 'sem estoque');
  const precoTexto = preco === null || preco === undefined ? 'sem preço nesta tabela' : `${formatarMoeda(preco)}${unidade}`;
  // O orçamento usa a tabela do instalador no Sankhya: o preço da consulta é só referência
  const partes = [`*${p.codigo} - ${p.nome}*`, tabela ? `Preço de referência (${tabela.nome}): ${precoTexto}` : 'Preço: consulte seu vendedor'];
  if (p.estoquePorFilial?.length) {
    for (const f of p.estoquePorFilial) partes.push(`${f.nome}: ${qtd(f.quantidade)}`);
    partes.push(`Total disponível: ${qtd(p.estoque)}`);
  } else partes.push(`Disponível: ${qtd(p.estoque)}`);
  return partes.join('\n');
}
