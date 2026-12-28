import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consultarSankhya, esquecerSessoesSankhya } from '../lib/erp/sankhya';
import { configPadrao, ErroErp, type ConfigErp, type CredenciaisErp } from '../lib/erp/tipos';

// Sankhya falso: cada chamada é registrada (url, cabeçalhos, corpo) e respondida pela função do teste.
type Chamada = { url: string; cabecalhos: Headers; corpo: string };
let chamadas: Chamada[] = [];

function sankhyaFalso(responder: (c: Chamada, n: number) => { status?: number; json: unknown }) {
  chamadas = [];
  vi.stubGlobal('fetch', async (url: URL | string, init: RequestInit = {}) => {
    const c: Chamada = { url: String(url), cabecalhos: new Headers(init.headers), corpo: String(init.body ?? '') };
    chamadas.push(c);
    const r = responder(c, chamadas.length);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
}

const CONSULTA_OK = {
  status: '1',
  responseBody: { fieldsMetadata: [{ name: 'CODIGO' }, { name: 'NOME' }, { name: 'UNIDADE' }, { name: 'ESTOQUE' }], rows: [[10234, 'Cabo 2,5mm', 'RL', 42]] },
};

const cred: CredenciaisErp = { token: 'xtoken-secreto', clientId: 'cid', clientSecret: 'segredo-do-cliente' };

function configOauth(): ConfigErp {
  const c = configPadrao();
  c.sankhya.modo = 'oauth';
  return c;
}

const ehLogin = (c: Chamada) => c.url === 'https://api.sankhya.com.br/authenticate';

beforeEach(() => esquecerSessoesSankhya(1));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('login OAuth do Sankhya (formato da collection)', () => {
  it('entra com Basic + X-Token e consulta com Bearer + X-Token', async () => {
    sankhyaFalso((c) => (ehLogin(c) ? { json: { access_token: 'AT1', expires_in: 300 } } : { json: CONSULTA_OK }));

    const r = await consultarSankhya(1, configOauth(), cred, 'cabo');

    expect(r.produtos.map((p) => p.codigo)).toEqual(['10234']);
    const [login, consulta] = chamadas;
    expect(login.url).toBe('https://api.sankhya.com.br/authenticate');
    expect(login.cabecalhos.get('authorization')).toBe(`Basic ${Buffer.from('cid:segredo-do-cliente').toString('base64')}`);
    expect(login.cabecalhos.get('x-token')).toBe('xtoken-secreto');
    expect(login.cabecalhos.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(login.corpo).toBe('grant_type=client_credentials');
    expect(consulta.url).toContain('https://api.sankhya.com.br/gateway/v1/mge/service.sbr?serviceName=DbExplorerSP.executeQuery');
    expect(consulta.cabecalhos.get('authorization')).toBe('Bearer AT1');
    expect(consulta.cabecalhos.get('x-token')).toBe('xtoken-secreto');
  });

  it('Basic recusado: tenta uma vez com client_id/client_secret no corpo e segue', async () => {
    sankhyaFalso((c, n) => {
      if (ehLogin(c) && n === 1) return { status: 401, json: { error: 'invalid_client' } };
      if (ehLogin(c)) return { json: { access_token: 'AT2', expires_in: 300 } };
      return { json: CONSULTA_OK };
    });

    await consultarSankhya(1, configOauth(), cred, 'cabo');

    expect(chamadas).toHaveLength(3);
    const corpo = new URLSearchParams(chamadas[1].corpo);
    expect(corpo.get('grant_type')).toBe('client_credentials');
    expect(corpo.get('client_id')).toBe('cid');
    expect(corpo.get('client_secret')).toBe('segredo-do-cliente');
    expect(chamadas[1].cabecalhos.get('authorization')).toBeNull();
    expect(chamadas[1].cabecalhos.get('x-token')).toBe('xtoken-secreto');
    expect(chamadas[2].cabecalhos.get('authorization')).toBe('Bearer AT2');
  });

  it('os dois formatos recusados: erro sem segredo, sem X-Token e sem token de acesso', async () => {
    // Sankhya que devolve na mensagem o que recebeu (pior caso)
    sankhyaFalso((c) => ({ status: 401, json: { error: `recusado: ${c.cabecalhos.get('authorization')} ${c.cabecalhos.get('x-token')} ${c.corpo} AT1` } }));

    const erro = await consultarSankhya(1, configOauth(), cred, 'cabo').catch((e) => e);

    expect(erro).toBeInstanceOf(ErroErp);
    expect(erro.message).toContain('HTTP 401');
    for (const segredo of ['segredo-do-cliente', 'xtoken-secreto', Buffer.from('cid:segredo-do-cliente').toString('base64')]) {
      expect(erro.message).not.toContain(segredo);
    }
    expect(chamadas).toHaveLength(2);
  });

  it('expires_in 300: a sessão vale 240 s e é renovada antes de vencer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
    let logins = 0;
    sankhyaFalso((c) => (ehLogin(c) ? (logins++, { json: { access_token: `AT${logins}`, expires_in: 300 } }) : { json: CONSULTA_OK }));

    await consultarSankhya(1, configOauth(), cred, 'cabo');
    vi.setSystemTime(new Date('2026-12-16T12:03:59Z'));
    await consultarSankhya(1, configOauth(), cred, 'fio');
    expect(logins).toBe(1);

    vi.setSystemTime(new Date('2026-12-16T12:04:01Z'));
    await consultarSankhya(1, configOauth(), cred, 'tomada');
    expect(logins).toBe(2);
    expect(chamadas.at(-1)?.cabecalhos.get('authorization')).toBe('Bearer AT2');
  });
});

// ---- Task 2: chamadas de serviço e leitura sem SQL ----

/** Resposta do loadRecords no formato do Sankhya (entity vira objeto único quando há 1 registro) */
function entidades(campos: string[], linhas: unknown[][]) {
  const entity = linhas.map((l) => Object.fromEntries(l.map((v, i) => [`f${i}`, v === null ? {} : { $: String(v) }])));
  return {
    status: '1',
    responseBody: { entities: { total: String(linhas.length), metadata: { fields: { field: campos.map((name) => ({ name })) } }, ...(linhas.length ? { entity: linhas.length === 1 ? entity[0] : entity } : {}) } },
  };
}

type CorpoServico = { serviceName?: string; requestBody?: { sql?: string; dataSet?: { rootEntity?: string; criteria?: { expression?: { $?: string }; parameter?: { $: string; type: string }[] | { $: string; type: string } } } } };
const corpoDe = (c: Chamada): CorpoServico => (ehLogin(c) ? {} : (JSON.parse(c.corpo || '{}') as CorpoServico));
const servicoDe = (c: Chamada) => new URL(c.url).searchParams.get('serviceName');
const entidadeDe = (c: Chamada) => corpoDe(c).requestBody?.dataSet?.rootEntity;
const parametros = (c: Chamada) => {
  const p = corpoDe(c).requestBody?.dataSet?.criteria?.parameter;
  return (Array.isArray(p) ? p : p ? [p] : []).map((x) => x.$);
};

describe('chamarServico', () => {
  it('status 0 com mensagem em base64 vira ErroErp com o texto decodificado', async () => {
    const { chamarServico } = await import('../lib/erp/sankhya');
    const msg = Buffer.from('Produto inexistente na base de dados').toString('base64');
    sankhyaFalso((c) => (ehLogin(c) ? { json: { access_token: 'AT1', expires_in: 300 } } : { json: { status: '0', statusMessage: msg } }));

    const erro = (await chamarServico(1, configOauth(), cred, 'CRUDServiceProvider.loadRecords', {}).catch((e: Error) => e)) as Error;

    expect(erro).toBeInstanceOf(ErroErp);
    expect(erro.name).toBe('ErroErp');
    expect(erro.message).toContain('Produto inexistente na base de dados');
    expect(chamadas[1].url).toContain('serviceName=CRUDServiceProvider.loadRecords');
    expect(chamadas[1].cabecalhos.get('x-token')).toBe('xtoken-secreto');
  });

  it('recusa por permissão vira ErroSemPermissao (com ou sem acento)', async () => {
    const { chamarServico } = await import('../lib/erp/sankhya');
    const { ErroSemPermissao } = await import('../lib/erp/tipos');
    for (const texto of ['Usuário não autorizado a executar o serviço', 'Acesso negado ao DbExplorer', 'Sem PERMISSAO para DbExplorerSP']) {
      esquecerSessoesSankhya(1);
      sankhyaFalso((c) => (ehLogin(c) ? { json: { access_token: 'AT1', expires_in: 300 } } : { json: { status: '0', statusMessage: texto } }));
      const erro = (await chamarServico(1, configOauth(), cred, 'DbExplorerSP.executeQuery', { sql: 'SELECT 1 FROM DUAL' }).catch((e: Error) => e)) as Error;
      expect(erro, texto).toBeInstanceOf(ErroSemPermissao);
      expect(erro).toBeInstanceOf(ErroErp);
    }
  });
});

describe('leitura automática: SQL recusado por permissão → serviços padrão', () => {
  function configServicos(): ConfigErp {
    const c = configOauth();
    c.tabelas = [{ codigo: 'PSD', nome: 'PSD', codTab: 1 }, { codigo: 'PSCF30', nome: 'PSCF 30%' }];
    c.sankhya.filiais = ['1', '2'];
    return c;
  }
  const NOMES = { '1': 'Matriz', '2': 'Loja Centro' };

  function responderServicos(c: Chamada) {
    if (ehLogin(c)) return { json: { access_token: 'AT1', expires_in: 300 } };
    if (servicoDe(c) === 'DbExplorerSP.executeQuery') return { json: { status: '0', statusMessage: 'Usuário não autorizado a executar DbExplorerSP' } };
    switch (entidadeDe(c)) {
      case 'Produto':
        return { json: entidades(['CODPROD', 'DESCRPROD', 'CODVOL'], [[10234, 'CABO FLEXIVEL 2,5MM', 'RL']]) };
      case 'Estoque':
        return { json: entidades(['CODPROD', 'CODEMP', 'ESTOQUE', 'RESERVADO'], [[10234, 1, 50, 8], [10234, 1, 5, 0], [10234, 2, 10, 0]]) };
      case 'TabelaPreco':
        return { json: entidades(['NUTAB', 'CODTAB', 'DTVIGOR'], [[7, 1, '01/01/2026'], [9, 1, '01/06/2026']]) };
      case 'Excecao':
        return { json: entidades(['CODPROD', 'NUTAB', 'VLRVENDA'], [[10234, 9, '189.9']]) };
    }
    return { json: { status: '0', statusMessage: 'inesperado' } };
  }

  it('consulta por loadRecords com a busca como parâmetro e monta estoque por filial e preço vigente', async () => {
    sankhyaFalso(responderServicos);

    const r = await consultarSankhya(1, configServicos(), cred, "cabo%' ; --", NOMES);

    expect(r.produtos).toEqual([
      {
        codigo: '10234',
        nome: 'CABO FLEXIVEL 2,5MM',
        unidade: 'RL',
        estoque: 57,
        precos: { PSD: 189.9, PSCF30: null },
        estoquePorFilial: [
          { codigo: '1', nome: 'Matriz', quantidade: 47 },
          { codigo: '2', nome: 'Loja Centro', quantidade: 10 },
        ],
      },
    ]);
    const sql = chamadas.find((c) => servicoDe(c) === 'DbExplorerSP.executeQuery')!;
    expect(corpoDe(sql).requestBody?.sql).not.toMatch(/[%';]\s*;|CABO%'/);
    const produto = chamadas.find((c) => entidadeDe(c) === 'Produto')!;
    expect(servicoDe(produto)).toBe('CRUDServiceProvider.loadRecords');
    const expressao = corpoDe(produto).requestBody?.dataSet?.criteria?.expression?.$ ?? '';
    expect(expressao).not.toContain('CABO');
    expect(expressao).toContain('?');
    expect(parametros(produto).join(' ')).toContain('CABO');
    for (const c of chamadas) {
      for (const p of parametros(c)) expect(p).not.toMatch(/['";]/);
    }
    // estoque e preços só da lista de produtos achados, também por parâmetro
    expect(parametros(chamadas.find((c) => entidadeDe(c) === 'Estoque')!)).toContain('10234');
    expect(parametros(chamadas.find((c) => entidadeDe(c) === 'Excecao')!)).toEqual(['10234']);
  });

  it('procura cada palavra em qualquer ordem, com vírgula ou ponto, sempre por parâmetro', async () => {
    sankhyaFalso(responderServicos);
    await consultarSankhya(1, configServicos(), cred, 'cabo de 2,5', NOMES);
    const produto = chamadas.find((c) => entidadeDe(c) === 'Produto')!;
    expect(corpoDe(produto).requestBody?.dataSet?.criteria?.expression?.$).toBe("this.ATIVO = 'S' AND UPPER(this.DESCRPROD) LIKE ? AND (UPPER(this.DESCRPROD) LIKE ? OR UPPER(this.DESCRPROD) LIKE ?)");
    expect(parametros(produto)).toEqual(['%CABO%', '%2.5%', '%2,5%']);
  });

  it('guarda por 1 h que a empresa usa serviços: a 2ª consulta nem tenta o SQL', async () => {
    sankhyaFalso(responderServicos);
    await consultarSankhya(1, configServicos(), cred, 'cabo', NOMES);
    const antes = chamadas.filter((c) => servicoDe(c) === 'DbExplorerSP.executeQuery').length;
    await consultarSankhya(1, configServicos(), cred, 'fio', NOMES);
    expect(chamadas.filter((c) => servicoDe(c) === 'DbExplorerSP.executeQuery').length).toBe(antes);
  });

  it('leitura "sql": recusa por permissão não troca de caminho, vira erro', async () => {
    sankhyaFalso(responderServicos);
    const c = configServicos();
    c.sankhya.leitura = 'sql';
    await expect(consultarSankhya(1, c, cred, 'cabo', NOMES)).rejects.toThrow('não autorizado');
    expect(chamadas.some((x) => entidadeDe(x) === 'Produto')).toBe(false);
  });
});

// ---- Task 3: diagnóstico do "Testar" ----

describe('diagnosticarSankhya', () => {
  const LOGIN_OK = { json: { access_token: 'AT1', expires_in: 300 } };

  it('login ok, SQL recusado por permissão, serviços ok e orçamento configurado; nada é gravado no Sankhya', async () => {
    const { diagnosticarSankhya } = await import('../lib/erp/sankhya');
    sankhyaFalso((c) => {
      if (ehLogin(c)) return LOGIN_OK;
      if (servicoDe(c) === 'DbExplorerSP.executeQuery') return { json: { status: '0', statusMessage: 'Usuário não autorizado a executar DbExplorerSP' } };
      if (servicoDe(c) === 'CRUDServiceProvider.loadRecords') return { json: entidades(['CODPROD'], [[1]]) };
      return { json: { status: '0', statusMessage: 'inesperado' } };
    });
    const c = configOauth();
    c.sankhya.orcamento.topTeste = 999;
    c.sankhya.orcamento.empresaPadrao = 1;

    const d = await diagnosticarSankhya(1, c, cred);

    expect(d.login.ok).toBe(true);
    expect(d.sql.ok).toBe(false);
    expect(d.sql.mensagem).toMatch(/permiss/i);
    expect(d.servicos.ok).toBe(true);
    expect(d.orcamento).toEqual({ ok: true, mensagem: expect.stringContaining('999') });
    expect(chamadas.some((x) => servicoDe(x) === 'CACSP.incluirNota')).toBe(false);
  });

  it('SQL Oracle recusado por sintaxe: tenta SELECT 1 sem DUAL', async () => {
    const { diagnosticarSankhya } = await import('../lib/erp/sankhya');
    sankhyaFalso((c) => {
      if (ehLogin(c)) return LOGIN_OK;
      if (servicoDe(c) === 'DbExplorerSP.executeQuery')
        return corpoDe(c).requestBody?.sql?.includes('DUAL') ? { json: { status: '0', statusMessage: "Invalid object name 'DUAL'." } } : { json: { status: '1', responseBody: { fieldsMetadata: [], rows: [[1]] } } };
      return { json: entidades(['CODPROD'], [[1]]) };
    });
    const d = await diagnosticarSankhya(1, configOauth(), cred);
    expect(d.sql.ok).toBe(true);
  });

  it('login recusado: as 4 linhas explicam o que falta, sem lançar erro', async () => {
    const { diagnosticarSankhya } = await import('../lib/erp/sankhya');
    sankhyaFalso(() => ({ status: 401, json: { error: 'invalid_client' } }));

    const d = await diagnosticarSankhya(1, configOauth(), cred);

    expect(d.login.ok).toBe(false);
    expect(d.login.mensagem).toContain('HTTP 401');
    expect(d.sql).toEqual({ ok: false, mensagem: 'Não testado: o login falhou.' });
    expect(d.servicos).toEqual({ ok: false, mensagem: 'Não testado: o login falhou.' });
    expect(d.orcamento.ok).toBe(false);
    expect(d.orcamento.mensagem).toContain('TOP de teste');
  });
});

// ---- Task 4: parceiro ativo no Sankhya ----

describe('situacaoParceiroSankhya', () => {
  const LOGIN_OK = { json: { access_token: 'AT1', expires_in: 300 } };
  const CAMPOS = ['CODPARC', 'ATIVO', 'BLOQUEAR'];
  const responderParceiro = (linha: unknown[] | null) => (c: Chamada) => (ehLogin(c) ? LOGIN_OK : { json: entidades(CAMPOS, linha ? [linha] : []) });

  beforeEach(async () => (await import('../lib/erp/parceiro')).limparCacheParceiros());

  it.each([
    [[77, 'S', 'N'], 'ativo'],
    [[77, 'N', 'N'], 'inativo'],
    [[77, 'S', 'S'], 'inativo'],
    [null, 'inativo'],
  ] as const)('%j → %s', async (linha, esperado) => {
    const { situacaoParceiroSankhya } = await import('../lib/erp/parceiro');
    sankhyaFalso(responderParceiro(linha ? [...linha] : null));
    expect(await situacaoParceiroSankhya(1, configOauth(), cred, 77)).toBe(esperado);
    const consulta = chamadas.find((c) => entidadeDe(c) === 'Parceiro')!;
    expect(corpoDe(consulta).requestBody?.dataSet?.criteria?.expression?.$).toBe('this.CODPARC = ?');
    expect(parametros(consulta)).toEqual(['77']);
  });

  it('erro do Sankhya → desconhecido, sem guardar no cache', async () => {
    const { situacaoParceiroSankhya } = await import('../lib/erp/parceiro');
    sankhyaFalso((c) => (ehLogin(c) ? LOGIN_OK : { json: { status: '0', statusMessage: 'Erro interno' } }));
    expect(await situacaoParceiroSankhya(1, configOauth(), cred, 77)).toBe('desconhecido');
    sankhyaFalso(responderParceiro([77, 'S', 'N']));
    expect(await situacaoParceiroSankhya(1, configOauth(), cred, 77)).toBe('ativo');
  });

  it('guarda a resposta por 10 minutos por empresa e parceiro', async () => {
    const { situacaoParceiroSankhya } = await import('../lib/erp/parceiro');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
    sankhyaFalso(responderParceiro([77, 'N', 'N']));
    expect(await situacaoParceiroSankhya(1, configOauth(), cred, 77)).toBe('inativo');
    const feitas = chamadas.length;

    vi.setSystemTime(new Date('2026-12-16T12:09:00Z'));
    expect(await situacaoParceiroSankhya(1, configOauth(), cred, 77)).toBe('inativo');
    expect(chamadas.length).toBe(feitas);

    vi.setSystemTime(new Date('2026-12-16T12:11:00Z'));
    await situacaoParceiroSankhya(1, configOauth(), cred, 77);
    expect(chamadas.length).toBeGreaterThan(feitas);
  });
});

// ---- Task 6: inclusão do orçamento no Sankhya ----

describe('incluirNotaOrcamento', () => {
  const LOGIN_OK = { json: { access_token: 'AT1', expires_in: 300 } };
  const dados = {
    codParc: 77,
    codEmp: 1,
    codVend: 55,
    top: 999,
    tipoNegociacao: 12,
    natureza: 1010100,
    centroResultado: null,
    observacao: 'FutureChat #8 - Orçamento pelo WhatsApp',
    itens: [
      { codProd: 10234, quantidade: 10, unidade: 'RL' },
      { codProd: 555, quantidade: 2.5, unidade: null },
    ],
  };
  type Valor = { $?: string };
  type CorpoNota = { requestBody?: { nota?: { cabecalho?: Record<string, Valor>; itens?: { INFORMARPRECO?: string; item?: Record<string, Valor>[] } } } };

  it('monta cabeçalho e itens sem VLRUNIT e devolve o NUNOTA', async () => {
    const { incluirNotaOrcamento } = await import('../lib/erp/orcamentoSankhya');
    sankhyaFalso((c) => (ehLogin(c) ? LOGIN_OK : { json: { status: '1', responseBody: { pk: { NUNOTA: { $: '5001' } } } } }));

    expect(await incluirNotaOrcamento(1, configOauth(), cred, dados)).toEqual({ nunota: 5001 });

    const chamada = chamadas.find((c) => servicoDe(c) === 'CACSP.incluirNota')!;
    expect(chamada.cabecalhos.get('x-token')).toBe('xtoken-secreto');
    const nota = (JSON.parse(chamada.corpo) as CorpoNota).requestBody!.nota!;
    expect(nota.cabecalho).toMatchObject({
      CODPARC: { $: '77' },
      CODEMP: { $: '1' },
      CODVEND: { $: '55' },
      CODTIPOPER: { $: '999' },
      CODTIPVENDA: { $: '12' },
      CODNAT: { $: '1010100' },
      TIPMOV: { $: 'P' },
      OBSERVACAO: { $: 'FutureChat #8 - Orçamento pelo WhatsApp' },
    });
    expect(nota.cabecalho!.NUNOTA).toEqual({});
    expect(nota.cabecalho!.DTNEG?.$).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(nota.cabecalho!.CODCENCUS).toBeUndefined();
    expect(nota.itens!.INFORMARPRECO).toBe('False');
    expect(nota.itens!.item!.map((i) => [i.CODPROD?.$, i.QTDNEG?.$, i.CODVOL?.$])).toEqual([
      ['10234', '10', 'RL'],
      ['555', '2.5', undefined],
    ]);
    for (const item of nota.itens!.item!) expect(item.VLRUNIT).toBeUndefined();
  });

  it('sem vendedor no Sankhya: CODVEND fica fora', async () => {
    const { incluirNotaOrcamento } = await import('../lib/erp/orcamentoSankhya');
    sankhyaFalso((c) => (ehLogin(c) ? LOGIN_OK : { json: { status: '1', responseBody: { pk: { NUNOTA: { $: '5002' } } } } }));
    await incluirNotaOrcamento(1, configOauth(), cred, { ...dados, codVend: null });
    const nota = (JSON.parse(chamadas.find((c) => servicoDe(c) === 'CACSP.incluirNota')!.corpo) as CorpoNota).requestBody!.nota!;
    expect(nota.cabecalho!.CODVEND).toBeUndefined();
  });

  it('recusa do Sankhya (status 0) e resposta sem NUNOTA viram ErroErp', async () => {
    const { incluirNotaOrcamento } = await import('../lib/erp/orcamentoSankhya');
    sankhyaFalso((c) => (ehLogin(c) ? LOGIN_OK : { json: { status: '0', statusMessage: 'Parceiro sem tabela de preço' } }));
    await expect(incluirNotaOrcamento(1, configOauth(), cred, dados)).rejects.toThrow('Parceiro sem tabela de preço');
    esquecerSessoesSankhya(1);
    sankhyaFalso((c) => (ehLogin(c) ? LOGIN_OK : { json: { status: '1', responseBody: {} } }));
    await expect(incluirNotaOrcamento(1, configOauth(), cred, dados)).rejects.toBeInstanceOf(ErroErp);
  });

  it('procurarNotaPorMarca acha só a marca exata (FutureChat #8 não casa com #80)', async () => {
    const { procurarNotaPorMarca } = await import('../lib/erp/orcamentoSankhya');
    sankhyaFalso((c) =>
      ehLogin(c) ? LOGIN_OK : { json: entidades(['NUNOTA', 'OBSERVACAO'], [[7001, 'FutureChat #80 - Orçamento'], [7002, 'FutureChat #8 - Orçamento']]) },
    );
    expect(await procurarNotaPorMarca(1, configOauth(), cred, 'FutureChat #8', { codParc: 77, top: 999 })).toBe(7002);
    const busca = chamadas.find((c) => entidadeDe(c) === 'CabecalhoNota')!;
    expect(parametros(busca)[0]).toBe('%FutureChat #8%');
  });
});

describe('login no servidor direto', () => {
  it('erro do login não mostra a senha nem o usuário que o Sankhya devolver', async () => {
    const c = configPadrao();
    c.sankhya.modo = 'direto';
    c.sankhya.url = 'http://10.0.0.5:8180';
    sankhyaFalso(() => ({ json: { status: '0', statusMessage: 'Senha senha-secreta-123 inválida para usuario-sankhya' } }));
    const erro = (await consultarSankhya(1, c, { usuario: 'usuario-sankhya', senha: 'senha-secreta-123' }, 'cabo').catch((e: Error) => e)) as Error;
    expect(erro).toBeInstanceOf(ErroErp);
    expect(erro.message).not.toContain('senha-secreta-123');
    expect(erro.message).not.toContain('usuario-sankhya');
  });
});

// ---- Leitura por páginas (50 linhas por vez) e ordem da busca ----

describe('páginas do loadRecords e ordem da busca', () => {
  const LOGIN_OK = { json: { access_token: 'AT1', expires_in: 300 } };
  const POR_PAGINA = 50;
  const paginaDe = (c: Chamada) => Number((JSON.parse(c.corpo) as { requestBody: { dataSet: { offsetPage: string } } }).requestBody.dataSet.offsetPage);
  const paginado = (c: Chamada, campos: string[], linhas: unknown[][]) => {
    const p = paginaDe(c);
    const r = entidades(campos, linhas.slice(p * POR_PAGINA, (p + 1) * POR_PAGINA));
    Object.assign(r.responseBody.entities, { hasMoreResult: String((p + 1) * POR_PAGINA < linhas.length) });
    return { json: r };
  };
  const nomeDe = (n: number) => `CABO ${String(n).padStart(4, '0')}`;

  /** ERP com produtos 1..n; saldo: [CODPROD, CODEMP, ESTOQUE, RESERVADO] */
  function erp(n: number, saldo: number[][]) {
    sankhyaFalso((c) => {
      if (ehLogin(c)) return LOGIN_OK;
      if (entidadeDe(c) === 'Produto') return paginado(c, ['CODPROD', 'DESCRPROD', 'CODVOL'], Array.from({ length: n }, (_, i) => [i + 1, nomeDe(i + 1), 'UN']));
      if (entidadeDe(c) === 'Estoque') {
        const codigos = new Set(parametros(c));
        const soComSaldo = /ESTOQUE > /.test(corpoDe(c).requestBody?.dataSet?.criteria?.expression?.$ ?? '');
        return paginado(c, ['CODPROD', 'CODEMP', 'ESTOQUE', 'RESERVADO'], saldo.filter((s) => codigos.has(String(s[0])) && (!soComSaldo || s[2] > s[3])));
      }
      return { json: entidades([], []) };
    });
  }
  function config(maxResultados: number) {
    const c = configOauth();
    c.sankhya.leitura = 'servicos';
    c.maxResultados = maxResultados;
    return c;
  }

  it('soma o estoque de todas as páginas, não só das primeiras 50 linhas', async () => {
    erp(1, Array.from({ length: 120 }, (_, i) => [1, i + 1, 2, 1]));
    const r = await consultarSankhya(1, config(5), cred, 'cabo');
    expect(r.produtos[0].estoque).toBe(120);
    expect(r.produtos[0].estoquePorFilial).toHaveLength(120);
  });

  it('põe os produtos com saldo primeiro, mesmo os que estão nas últimas páginas, e informa o total', async () => {
    erp(230, [[228, 1, 9, 0], [3, 1, 4, 4], [120, 1, 7, 2]]);
    const r = await consultarSankhya(1, config(4), cred, 'cabo');
    expect(r.produtos.map((p) => [p.codigo, p.estoque])).toEqual([['120', 5], ['228', 9], ['1', 0], ['2', 0]]);
    expect(r.total).toBe(230);
    expect(r.totalParcial).toBeFalsy();
  });

  it('código exato vem antes de tudo, mesmo sem saldo', async () => {
    erp(60, [[7, 1, 9, 0]]);
    const r = await consultarSankhya(1, config(2), cred, '55');
    expect(r.produtos.map((p) => p.codigo)).toEqual(['55', '7']);
  });

  it('com o mesmo saldo, nome que começa com o texto procurado vem antes', async () => {
    sankhyaFalso((c) => {
      if (ehLogin(c)) return LOGIN_OK;
      if (entidadeDe(c) === 'Produto') return { json: entidades(['CODPROD', 'DESCRPROD', 'CODVOL'], [[1, 'ALICATE CABO LONGO', 'UN'], [2, 'CABO PP', 'UN'], [3, 'CABO FLEX', 'UN']]) };
      return { json: entidades(['CODPROD', 'CODEMP', 'ESTOQUE', 'RESERVADO'], [[1, 1, 5, 0], [2, 1, 5, 0], [3, 1, 5, 0]]) };
    });
    const r = await consultarSankhya(1, config(5), cred, 'cabo');
    expect(r.produtos.map((p) => p.codigo)).toEqual(['3', '2', '1']);
  });

  it('busca genérica demais para no teto de 1000 produtos e avisa que o total é parcial', async () => {
    erp(1200, [[1, 1, 1, 0]]);
    const r = await consultarSankhya(1, config(5), cred, 'cabo');
    expect(r.total).toBe(1000);
    expect(r.totalParcial).toBe(true);
    expect(Math.max(...chamadas.filter((c) => entidadeDe(c) === 'Produto').map(paginaDe))).toBe(19);
  });

  it('o "Testar" lê só a primeira página de produtos', async () => {
    const { diagnosticarSankhya } = await import('../lib/erp/sankhya');
    erp(5000, []);
    const d = await diagnosticarSankhya(1, config(5), cred);
    expect(d.servicos.ok).toBe(true);
    expect(chamadas.filter((c) => entidadeDe(c) === 'Produto')).toHaveLength(1);
  });
});

describe('preço vigente das tabelas', () => {
  // [NUTAB, CODTAB, DTVIGOR, CODTABORIG, PERCENTUAL]
  const VERSOES = [
    [30, 1, '01/12/2026', 1, null],
    [10, 1, '01/06/2026', 1, null],
    [31, 1, '15/11/2026', 1, null], // NUTAB maior com data menor: vale a data
    [20, 2, '01/05/2026', 1, 30],
    [40, 5, '01/09/2026', 1, 50],
  ];
  async function precos(excecoes: unknown[][], versoes: unknown[][] = VERSOES) {
    sankhyaFalso((c) => {
      if (ehLogin(c)) return { json: { access_token: 'AT1', expires_in: 300 } };
      switch (entidadeDe(c)) {
        case 'Produto':
          return { json: entidades(['CODPROD', 'DESCRPROD', 'CODVOL'], [[77, 'CABO PP', 'MT']]) };
        case 'TabelaPreco':
          return { json: entidades(['NUTAB', 'CODTAB', 'DTVIGOR', 'CODTABORIG', 'PERCENTUAL'], versoes) };
        case 'Excecao':
          return { json: entidades(['CODPROD', 'NUTAB', 'VLRVENDA'], excecoes) };
      }
      return { json: entidades([], []) };
    });
    const c = configOauth();
    c.sankhya.leitura = 'servicos';
    c.tabelas = [{ codigo: 'PSD', nome: 'PSD', codTab: 1 }, { codigo: 'P30', nome: '30', codTab: 2 }, { codigo: 'P50', nome: '50', codTab: 5 }];
    return (await consultarSankhya(1, c, cred, 'cabo')).produtos[0].precos;
  }

  it('produto fora da versão mais nova usa a última versão em que ele apareceu, pela data de vigência', async () => {
    expect((await precos([[77, 10, '8'], [77, 31, '10']])).PSD).toBe(10);
    expect((await precos([[77, 30, '12'], [77, 31, '10']])).PSD).toBe(12);
  });

  it('tabela derivada: percentual sobre a origem, em centavos; preço próprio vale no lugar da conta', async () => {
    expect(await precos([[77, 30, '19.47']])).toEqual({ PSD: 19.47, P30: 25.31, P50: 29.21 });
    expect(await precos([[77, 30, '10'], [77, 20, '14.5']])).toEqual({ PSD: 10, P30: 14.5, P50: 15 });
  });

  it('sem preço na origem, preço zerado ou origem em círculo: fica sem preço', async () => {
    const nada = { PSD: null, P30: null, P50: null };
    expect(await precos([])).toEqual(nada);
    expect(await precos([[77, 10, '8'], [77, 30, '0']])).toEqual(nada);
    expect(await precos([], [[1, 1, '01/01/2026', 2, 10], [2, 2, '01/01/2026', 1, 10]])).toEqual(nada);
  });
});
