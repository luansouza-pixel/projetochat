import { describe, expect, it } from 'vitest';
import { buscaParaSql, formasDaPalavra, lerConfig, lerNumero, mapearRest, mapearSankhya, ordenarProdutos, palavrasDaBusca, pegarCaminho, tabelaDoEstado, textoProdutos } from '../lib/erp/mapear';
import { montarRequisicaoRest } from '../lib/erp/rest';
import { montarSql } from '../lib/erp/sankhya';
import { configPadrao, ErroErp } from '../lib/erp/tipos';

describe('lerNumero', () => {
  it.each([
    [189.9, 189.9],
    ['189.90', 189.9],
    ['189,90', 189.9],
    ['1.234,56', 1234.56],
    ['R$ 1.234,56', 1234.56],
    ['1.234.567', 1234567],
    ['-3', -3],
    ['', null],
    ['abc', null],
    [null, null],
    [Number.NaN, null],
  ])('%j → %j', (entrada, esperado) => {
    expect(lerNumero(entrada)).toBe(esperado);
  });
});

describe('pegarCaminho', () => {
  const obj = { data: { itens: [{ preco: { psd: 10 } }] }, constructor: 1 };
  it('segue pontos e índices de lista', () => {
    expect(pegarCaminho(obj, 'data.itens.0.preco.psd')).toBe(10);
  });
  it('vazio devolve o próprio objeto; caminho que não existe devolve undefined', () => {
    expect(pegarCaminho(obj, '')).toBe(obj);
    expect(pegarCaminho(obj, 'data.nada.x')).toBeUndefined();
  });
  it('não lê propriedades herdadas (__proto__, toString)', () => {
    expect(pegarCaminho({}, '__proto__')).toBeUndefined();
    expect(pegarCaminho({}, 'toString')).toBeUndefined();
  });
});

describe('buscaParaSql / montarSql', () => {
  it('maiúsculas, sem acento, sem aspas nem símbolos', () => {
    expect(buscaParaSql("  cabo flexível 2,5mm' OR '1'='1 ")).toBe('CABO FLEXIVEL 25MM OR 11');
    expect(buscaParaSql('TUBO-20/3.5')).toBe('TUBO-20/3.5');
  });
  it('texto só com símbolos é recusado', () => {
    expect(() => buscaParaSql("';--")).toThrow(ErroErp);
  });
  it('troca {busca} e tira comentários e o ; final', () => {
    const sql = "-- comentário\nSELECT 1 AS CODIGO FROM DUAL WHERE X LIKE '%{busca}%'; ";
    expect(montarSql(sql, "fio'")).toBe("SELECT 1 AS CODIGO FROM DUAL WHERE X LIKE '%FIO%'");
  });
  it('exige SELECT, {busca} e uma consulta só', () => {
    expect(() => montarSql('SELECT 1 FROM DUAL', 'x')).toThrow('{busca}');
    expect(() => montarSql("DELETE FROM TGFPRO WHERE X = '{busca}'", 'x')).toThrow('SELECT');
    expect(() => montarSql("SELECT 1 FROM DUAL WHERE X='{busca}'; DROP TABLE Y", 'x')).toThrow('uma consulta só');
  });
});

describe('lerConfig', () => {
  it('sem nada devolve o padrão com as 3 tabelas', () => {
    const c = lerConfig(undefined);
    expect(c.tabelas.map((t) => t.codigo)).toEqual(['PSD', 'PSCF30', 'PSCF50']);
    expect(c.cacheMinutos).toBe(3);
  });
  it('limita números e normaliza o código da tabela', () => {
    const c = lerConfig({ cacheMinutos: 999, maxResultados: 0, tabelas: [{ codigo: 'psd', nome: '' }] });
    expect(c.cacheMinutos).toBe(60);
    expect(c.maxResultados).toBe(1);
    expect(c.tabelas).toEqual([{ codigo: 'PSD', nome: 'PSD' }]);
  });
  it('recusa tabela repetida ou com código inválido', () => {
    expect(() => lerConfig({ tabelas: [{ codigo: 'A', nome: 'a' }, { codigo: 'A', nome: 'b' }] })).toThrow('repetida');
    expect(() => lerConfig({ tabelas: [{ codigo: 'PS D', nome: 'x' }] })).toThrow('inválido');
  });
});

describe('mapearRest', () => {
  const config = lerConfig({
    rest: {
      caminhoLista: 'data',
      campos: { codigo: 'cod', nome: 'descricao', unidade: 'un', estoque: 'saldo.disponivel' },
      precos: { PSD: 'tabelas.psd', PSCF30: 'tabelas.pscf30', PSCF50: '' },
    },
  });
  it('converte os itens pelo mapeamento', () => {
    const resposta = { data: [{ cod: 101, descricao: 'Cabo 2,5mm', un: 'RL', saldo: { disponivel: '35' }, tabelas: { psd: '189,90', pscf30: 132.93 } }, { descricao: 'sem código' }] };
    expect(mapearRest(resposta, config)).toEqual([
      { codigo: '101', nome: 'Cabo 2,5mm', unidade: 'RL', estoque: 35, precos: { PSD: 189.9, PSCF30: 132.93, PSCF50: null }, estoquePorFilial: [] },
    ]);
  });
  it('explica quando a lista não está no caminho informado', () => {
    expect(() => mapearRest({ itens: [] }, config)).toThrow('"data"');
  });
});

describe('mapearSankhya', () => {
  it('usa os nomes das colunas (qualquer caixa) e PRECO_<tabela>', () => {
    const produtos = mapearSankhya(['codigo', 'NOME', 'UNIDADE', 'ESTOQUE', 'PRECO_PSD', 'PRECO_PSCF30'], [[5, 'Disjuntor 20A', 'UN', 12, 25.5, null]], configPadrao());
    expect(produtos).toEqual([{ codigo: '5', nome: 'Disjuntor 20A', unidade: 'UN', estoque: 12, precos: { PSD: 25.5, PSCF30: null, PSCF50: null }, estoquePorFilial: [] }]);
  });
  it('ESTOQUE_<CODEMP> vira estoque por filial, com o nome da filial do painel', () => {
    const produtos = mapearSankhya(['CODIGO', 'NOME', 'UNIDADE', 'ESTOQUE_1', 'ESTOQUE_2', 'ESTOQUE_7'], [[10234, 'Cabo', 'RL', 42, 10, '3']], configPadrao(), { '1': 'Matriz', '2': 'Loja Centro' });
    expect(produtos[0].estoquePorFilial).toEqual([
      { codigo: '1', nome: 'Matriz', quantidade: 42 },
      { codigo: '2', nome: 'Loja Centro', quantidade: 10 },
      { codigo: '7', nome: 'Empresa 7', quantidade: 3 },
    ]);
    expect(produtos[0].estoque).toBe(55);
  });
  it('filiais exibidas na configuração filtram as colunas de estoque', () => {
    const config = configPadrao();
    config.sankhya.filiais = ['2'];
    const produtos = mapearSankhya(['CODIGO', 'ESTOQUE', 'ESTOQUE_1', 'ESTOQUE_2'], [[1, 99, 42, 10]], config, { '2': 'Loja Centro' });
    expect(produtos[0].estoquePorFilial).toEqual([{ codigo: '2', nome: 'Loja Centro', quantidade: 10 }]);
    expect(produtos[0].estoque).toBe(99);
  });
  it('sem a coluna CODIGO explica o que falta', () => {
    expect(() => mapearSankhya(['CODPROD'], [], configPadrao())).toThrow('CODIGO');
  });
});

describe('montarRequisicaoRest', () => {
  it('codifica a busca na URL e monta o Bearer', () => {
    const config = lerConfig({ rest: { url: 'https://erp.local/produtos?q={busca}', autenticacao: 'bearer' } });
    const { url, init } = montarRequisicaoRest(config, { token: 'abc' }, 'cabo & fio');
    expect(url).toBe('https://erp.local/produtos?q=cabo%20%26%20fio');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer abc');
  });
  it('POST: a busca entra escapada no JSON', () => {
    const config = lerConfig({ rest: { url: 'https://erp.local/busca', metodo: 'POST', corpo: '{"termo":"{busca}"}' } });
    const { init } = montarRequisicaoRest(config, {}, 'tubo "1/2"');
    expect(JSON.parse(String(init.body))).toEqual({ termo: 'tubo "1/2"' });
  });
  it('autenticação sem credencial explica o que falta', () => {
    const config = lerConfig({ rest: { url: 'https://erp.local', autenticacao: 'basic' } });
    expect(() => montarRequisicaoRest(config, { usuario: 'x' }, 'a')).toThrow('usuário e a senha');
  });
});

describe('textoProdutos', () => {
  const tabela = { codigo: 'PSCF30', nome: 'PSCF 30%' };
  it('mostra o preço só da tabela escolhida e a quantidade disponível', () => {
    const texto = textoProdutos([{ codigo: '101', nome: 'Cabo 2,5mm', unidade: 'RL', estoque: 35, precos: { PSD: 189.9, PSCF30: 132.93 }, estoquePorFilial: [] }], tabela, 'cabo');
    expect(texto).toBe('Encontrei este produto:\n\n*101 - Cabo 2,5mm*\nPreço de referência (PSCF 30%): R$ 132,93 / RL\nDisponível: 35 RL');
    expect(texto).not.toContain('189');
  });
  it('com estoque por filial: uma linha por filial e o total', () => {
    const texto = textoProdutos(
      [{ codigo: '10234', nome: 'Cabo 2,5mm', unidade: 'RL', estoque: 52, precos: { PSCF30: 132.93 }, estoquePorFilial: [{ codigo: '1', nome: 'Matriz', quantidade: 42 }, { codigo: '2', nome: 'Loja Centro', quantidade: 0 }] }],
      tabela,
      'cabo',
    );
    expect(texto).toBe('Encontrei este produto:\n\n*10234 - Cabo 2,5mm*\nPreço de referência (PSCF 30%): R$ 132,93 / RL\nMatriz: 42 RL\nLoja Centro: sem estoque\nTotal disponível: 52 RL');
  });
  it('sem estoque, sem preço e nada encontrado', () => {
    const texto = textoProdutos([{ codigo: '7', nome: 'Fita', unidade: null, estoque: 0, precos: {}, estoquePorFilial: [] }], tabela, 'fita');
    expect(texto).toContain('Preço de referência (PSCF 30%): sem preço nesta tabela');
    expect(texto).toContain('Disponível: sem estoque');
    expect(textoProdutos([], tabela, 'xyz')).toContain('Não encontrei produto para "xyz"');
  });
});

describe('lerConfig: Sankhya (leitura, filiais, CODTAB e orçamento)', () => {
  it('sem orçamento salvo usa os padrões: modo de teste ligado e validade de 7 dias', () => {
    const s = lerConfig({}).sankhya;
    expect(s.leitura).toBe('auto');
    expect(s.filiais).toEqual([]);
    expect(s.orcamento).toEqual({ topOrcamento: null, topTeste: null, modoTeste: true, tipoNegociacao: null, natureza: null, centroResultado: null, validadeDias: 7, empresaPadrao: null });
  });
  it('códigos inválidos viram null; inteiros positivos ficam', () => {
    const o = lerConfig({
      sankhya: { orcamento: { topOrcamento: 999, topTeste: '998', modoTeste: false, tipoNegociacao: -1, natureza: 'abc', centroResultado: 1.5, validadeDias: 0, empresaPadrao: 1 } },
    }).sankhya.orcamento;
    expect(o).toEqual({ topOrcamento: 999, topTeste: 998, modoTeste: false, tipoNegociacao: null, natureza: null, centroResultado: null, validadeDias: 7, empresaPadrao: 1 });
  });
  it('lê CODTAB das tabelas, o modo de leitura e só filiais com código numérico', () => {
    const c = lerConfig({ tabelas: [{ codigo: 'psd', nome: 'PSD', codTab: 4 }, { codigo: 'X', nome: 'X', codTab: 'abc' }], sankhya: { leitura: 'servicos', filiais: ['1', ' 2 ', 'LOJA', '1'] } });
    expect(c.tabelas).toEqual([{ codigo: 'PSD', nome: 'PSD', codTab: 4 }, { codigo: 'X', nome: 'X' }]);
    expect(c.sankhya.leitura).toBe('servicos');
    expect(c.sankhya.filiais).toEqual(['1', '2']);
    expect(lerConfig({ sankhya: { leitura: 'qualquer' } }).sankhya.leitura).toBe('auto');
  });
});

describe('ordenarProdutos', () => {
  it('código exato, com saldo, saldo não informado e sem saldo, mantendo a ordem recebida no empate', () => {
    const p = (codigo: string, estoque: number | null) => ({ codigo, estoque });
    const r = ordenarProdutos([p('A', 0), p('B', null), p('C', 3), p('x1', 0), p('D', 9), p('E', -2)], ' X1 ');
    expect(r.map((x) => x.codigo)).toEqual(['x1', 'C', 'D', 'B', 'A', 'E']);
  });
});

describe('tabela de preço pelo estado da filial do cliente', () => {
  const MT = { codigo: 'PSD', nome: 'PSD MT', uf: 'MT' };
  const PA = { codigo: 'PSD_PA', nome: 'PSD PA', uf: 'PA', variacaoDe: 'PSD' };
  const OUTRA = { codigo: 'P30', nome: '30 MT', uf: 'MT' };

  it('usa a versão do estado; sem estado ou estado sem tabela: nenhuma', () => {
    const t = [MT, OUTRA, PA];
    expect(tabelaDoEstado(t, 'PSD', 'MT')).toBe(MT);
    expect(tabelaDoEstado(t, 'PSD', ' pa ')).toBe(PA);
    expect(tabelaDoEstado(t, 'PSD_PA', 'MT')).toBe(MT);
    expect(tabelaDoEstado(t, 'PSD', null)).toBeNull();
    expect(tabelaDoEstado(t, 'PSD', 'SP')).toBeNull();
    expect(tabelaDoEstado(t, 'P30', 'PA')).toBeNull();
  });

  it('empresa que não separa por estado continua como antes', () => {
    const t = [{ codigo: 'A', nome: 'A' }, { codigo: 'B', nome: 'B' }];
    expect(tabelaDoEstado(t, 'B', null)?.codigo).toBe('B');
    expect(tabelaDoEstado(t, 'NAO_EXISTE', 'PA')?.codigo).toBe('A');
  });

  it('sem tabela: mostra o estoque e manda consultar o vendedor, sem nenhum preço', () => {
    const texto = textoProdutos([{ codigo: '101', nome: 'Cabo', unidade: 'RL', estoque: 35, precos: { PSD: 189.9 }, estoquePorFilial: [] }], null, 'cabo');
    expect(texto).toContain('Preço: consulte seu vendedor');
    expect(texto).toContain('Disponível: 35 RL');
    expect(texto).not.toContain('189');
  });

  it('configuração guarda estado e versão, e recusa versão de tabela que não existe', () => {
    expect(lerConfig({ tabelas: [{ ...MT, uf: 'mt' }, PA] }).tabelas).toEqual([MT, PA]);
    expect(() => lerConfig({ tabelas: [{ ...PA, variacaoDe: 'SUMIU' }] })).toThrow(ErroErp);
    expect(() => lerConfig({ tabelas: [{ ...MT, variacaoDe: 'PSD_PA' }, PA] })).toThrow(ErroErp);
    expect(() => lerConfig({ tabelas: [{ ...MT, uf: 'M1' }] })).toThrow(ErroErp);
  });
});

describe('formasDaPalavra', () => {
  it.each([
    ['CABO', ['CABO']],
    ['2X1.5', ['2X1.5', '2X1,5']],
    ['4MM', ['4MM', '4,0', '4.0']],
    ['2X4MM2', ['2X4MM2', '2X4,0', '2X4.0']],
  ])('%s', (palavra, esperado) => expect(formasDaPalavra(palavra)).toEqual(esperado));
});

describe('palavrasDaBusca', () => {
  it.each([
    ['cabo de 3 pares', ['CABO', '3', 'PARES']],
    ['Cabo PP 2x1,5', ['CABO', 'PP', '2X1.5']],
    ['2X1.50mm', ['2X1.50']],
    ['cabo 2x1,5mm2', ['CABO', '2X1.5']],
    ['cabo 4mm', ['CABO', '4MM']],
    ['disjuntor 20a', ['DISJUNTOR', '20A']],
    ['câmera, intelbras.', ['CAMERA', 'INTELBRAS']],
    ["fio%' OR _", ['FIO', 'OR']],
    ['de', ['DE']],
    ['10234', ['10234']],
  ])('%s', (texto, esperado) => expect(palavrasDaBusca(texto)).toEqual(esperado));
  it('só símbolos é recusado', () => expect(() => palavrasDaBusca("';--")).toThrow(ErroErp));
});
