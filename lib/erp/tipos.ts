// Integração com o ERP: consulta ao vivo de produto, quantidade disponível e preços por tabela.
// Os parâmetros (sem segredo) ficam em IntegracaoErp.config; os segredos em IntegracaoErp.credenciais, cifrados.

export type TipoErp = 'SANKHYA' | 'REST';

/** Tabela de preço do ERP (ex.: PSD, PSCF 30%, PSCF 50%). O código é usado no fluxo e no mapeamento. */
/**
 * codTab: código da tabela no Sankhya (CODTAB), usado na leitura sem SQL.
 * uf: estado em que a tabela vale; variacaoDe: código da tabela de que esta é a versão em outro estado (PSD_PA → PSD).
 */
export type TabelaPreco = { codigo: string; nome: string; codTab?: number; uf?: string; variacaoDe?: string };

export type AutenticacaoRest = 'nenhuma' | 'bearer' | 'basic' | 'cabecalho';

export type ConfigRest = {
  /** URL de busca; {busca} é trocado pelo texto procurado (já codificado para URL) */
  url: string;
  metodo: 'GET' | 'POST';
  /** Corpo JSON do POST; {busca} é trocado pelo texto procurado (já escapado para JSON) */
  corpo: string;
  autenticacao: AutenticacaoRest;
  /** Nome do cabeçalho quando autenticacao = 'cabecalho' (ex.: x-api-key) */
  cabecalhoNome: string;
  /** Caminho até a lista de produtos na resposta (ex.: data.itens); vazio = a resposta já é a lista */
  caminhoLista: string;
  /** Caminho de cada campo dentro de um item (ex.: codigo, estoque.disponivel) */
  campos: { codigo: string; nome: string; unidade: string; estoque: string };
  /** Caminho do preço de cada tabela, pelo código da tabela */
  precos: Record<string, string>;
};

/** gateway = api.sankhya.com.br com token + appkey; oauth = api.sankhya.com.br com client id/secret; direto = servidor Sankhya da empresa */
export type ModoSankhya = 'gateway' | 'oauth' | 'direto';

export type ConfigSankhya = {
  modo: ModoSankhya;
  /** Endereço do servidor quando modo = direto (ex.: http://10.0.0.5:8180) */
  url: string;
  /** Consulta SQL; {busca} é trocado pelo texto procurado (limpo e em maiúsculas). Colunas: CODIGO, NOME, UNIDADE, ESTOQUE, PRECO_<código da tabela> */
  sql: string;
  /** auto = SQL quando o Sankhya libera o DbExplorerSP, senão os serviços padrão de leitura */
  leitura: LeituraSankhya;
  /** CODEMPs cujo estoque aparece por filial (= Filial.codigo); vazio = todas */
  filiais: string[];
  orcamento: ConfigOrcamento;
};

/**
 * Orçamento gravado no Sankhya (CACSP.incluirNota). Códigos do Sankhya; null = não informado.
 * modoTeste: grava na TOP de teste e só números marcados como testador usam o passo de orçamento.
 */
export type ConfigOrcamento = {
  topOrcamento: number | null;
  topTeste: number | null;
  modoTeste: boolean;
  tipoNegociacao: number | null;
  natureza: number | null;
  centroResultado: number | null;
  validadeDias: number;
  /** CODEMP usado quando o número não tem filial com código */
  empresaPadrao: number | null;
};

export const ORCAMENTO_PADRAO: ConfigOrcamento = {
  topOrcamento: null,
  topTeste: null,
  modoTeste: true,
  tipoNegociacao: null,
  natureza: null,
  centroResultado: null,
  validadeDias: 7,
  empresaPadrao: null,
};

export type LeituraSankhya = 'auto' | 'sql' | 'servicos';

export type ConfigErp = {
  tabelas: TabelaPreco[];
  /** Quanto tempo uma consulta fica guardada antes de perguntar ao ERP de novo */
  cacheMinutos: number;
  /** Máximo de produtos por resposta no WhatsApp (as telas do painel pedem mais) */
  maxResultados: number;
  rest: ConfigRest;
  sankhya: ConfigSankhya;
};

/** Chaves aceitas em IntegracaoErp.credenciais (sempre cifradas no banco) */
export const CHAVES_CREDENCIAIS_ERP = ['token', 'usuario', 'senha', 'cabecalhoValor', 'appkey', 'clientId', 'clientSecret'] as const;
export type ChaveCredencialErp = (typeof CHAVES_CREDENCIAIS_ERP)[number];
export type CredenciaisErp = Partial<Record<ChaveCredencialErp, string>>;

export type ProdutoErp = {
  codigo: string;
  nome: string;
  unidade: string | null;
  /** Quantidade disponível (já descontado o reservado, conforme o ERP devolve) */
  estoque: number | null;
  /** Preço por código de tabela; null = o ERP não devolveu preço nessa tabela */
  precos: Record<string, number | null>;
  /** Quantidade disponível em cada filial (CODEMP); vazio quando o ERP não detalha */
  estoquePorFilial: EstoqueFilial[];
};

export type EstoqueFilial = { codigo: string; nome: string; quantidade: number };

export type ResultadoConsulta = {
  produtos: ProdutoErp[];
  /** Quantos produtos a busca achou, antes de cortar no limite */
  total?: number;
  /** A busca passou do teto de leitura: há mais do que total */
  totalParcial?: boolean;
  /** Amostra crua para conferir o mapeamento na tela (1º item do REST ou colunas/1ª linha do Sankhya) */
  amostra?: unknown;
  /** Veio do cache, sem perguntar ao ERP */
  doCache?: boolean;
};

export class ErroErp extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroErp';
  }
}

/** O ERP não respondeu ou a conexão caiu: não dá para saber se uma gravação aconteceu */
export class ErroConexaoErp extends ErroErp {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroConexaoErp';
  }
}

/** O Sankhya recusou por falta de permissão (ex.: DbExplorerSP bloqueado para o app) */
export class ErroSemPermissao extends ErroErp {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroSemPermissao';
  }
}

export const TABELAS_PADRAO: TabelaPreco[] = [
  { codigo: 'PSD', nome: 'PSD' },
  { codigo: 'PSCF30', nome: 'PSCF 30%' },
  { codigo: 'PSCF50', nome: 'PSCF 50%' },
];

export const SQL_SANKHYA_PADRAO = `-- Ajuste os códigos das tabelas de preço (CODTAB) e das empresas de estoque (CODEMP).
-- {busca} é trocado pelo código ou nome procurado (limpo, em maiúsculas). Banco Oracle;
-- em SQL Server troque SYSDATE por GETDATE() e TO_CHAR por CAST(... AS VARCHAR).
SELECT PRO.CODPROD AS CODIGO,
       PRO.DESCRPROD AS NOME,
       PRO.CODVOL AS UNIDADE,
       -- Estoque por filial: uma coluna ESTOQUE_<CODEMP> por empresa (o nome vem da filial com esse código), ex.:
       -- (SELECT NVL(SUM(EST.ESTOQUE - EST.RESERVADO), 0) FROM TGFEST EST WHERE EST.CODPROD = PRO.CODPROD AND EST.CODEMP = 1) AS ESTOQUE_1,
       (SELECT NVL(SUM(EST.ESTOQUE - EST.RESERVADO), 0) FROM TGFEST EST
         WHERE EST.CODPROD = PRO.CODPROD AND EST.CODEMP IN (1)) AS ESTOQUE,
       (SELECT EXC.VLRVENDA FROM TGFEXC EXC WHERE EXC.CODPROD = PRO.CODPROD AND EXC.NUTAB =
         (SELECT MAX(TAB.NUTAB) FROM TGFTAB TAB WHERE TAB.CODTAB = 1 AND TAB.DTVIGOR <= SYSDATE)) AS PRECO_PSD,
       (SELECT EXC.VLRVENDA FROM TGFEXC EXC WHERE EXC.CODPROD = PRO.CODPROD AND EXC.NUTAB =
         (SELECT MAX(TAB.NUTAB) FROM TGFTAB TAB WHERE TAB.CODTAB = 2 AND TAB.DTVIGOR <= SYSDATE)) AS PRECO_PSCF30,
       (SELECT EXC.VLRVENDA FROM TGFEXC EXC WHERE EXC.CODPROD = PRO.CODPROD AND EXC.NUTAB =
         (SELECT MAX(TAB.NUTAB) FROM TGFTAB TAB WHERE TAB.CODTAB = 3 AND TAB.DTVIGOR <= SYSDATE)) AS PRECO_PSCF50
  FROM TGFPRO PRO
 WHERE PRO.ATIVO = 'S'
   AND (TO_CHAR(PRO.CODPROD) = '{busca}' OR UPPER(PRO.DESCRPROD) LIKE '%{busca}%')
 ORDER BY PRO.DESCRPROD`;

export function configPadrao(): ConfigErp {
  return {
    tabelas: TABELAS_PADRAO.map((t) => ({ ...t })),
    cacheMinutos: 3,
    maxResultados: 5,
    rest: {
      url: '',
      metodo: 'GET',
      corpo: '',
      autenticacao: 'nenhuma',
      cabecalhoNome: 'x-api-key',
      caminhoLista: '',
      campos: { codigo: 'codigo', nome: 'nome', unidade: 'unidade', estoque: 'estoque' },
      precos: { PSD: 'precos.PSD', PSCF30: 'precos.PSCF30', PSCF50: 'precos.PSCF50' },
    },
    sankhya: { modo: 'gateway', url: '', sql: SQL_SANKHYA_PADRAO, leitura: 'auto', filiais: [], orcamento: { ...ORCAMENTO_PADRAO } },
  };
}
