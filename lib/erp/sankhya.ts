import { createHash } from 'crypto';
import { baixarErp, chamarErp, trecho } from './http';
import { buscaParaSql, formasDaPalavra, lerNumero, mapearSankhya, nomeFilial, ordenarProdutos, palavrasDaBusca } from './mapear';
import { ErroErp, ErroSemPermissao, type ConfigErp, type CredenciaisErp, type ProdutoErp, type ResultadoConsulta } from './tipos';

// Conector Sankhya: login (gateway com token + appkey, gateway OAuth ou servidor direto)
// e chamadas aos serviços do mge (DbExplorerSP para SQL, CRUDServiceProvider.loadRecords para leitura sem SQL).

const GATEWAY = 'https://api.sankhya.com.br';
const SESSAO_MS = 20 * 60 * 1000;

/** xToken: no modo OAuth o gateway exige o X-Token também nas chamadas depois do login */
type Sessao = { tipo: 'bearer' | 'jsession'; valor: string; expira: number; xToken?: string };
const g = globalThis as unknown as { __sessoesSankhya?: Map<string, Sessao> };
const sessoes = (g.__sessoesSankhya ??= new Map());

/** Chave da sessão guardada: muda quando qualquer credencial ou endereço muda */
function chaveSessao(empresaId: number, config: ConfigErp, cred: CredenciaisErp): string {
  const base = JSON.stringify([config.sankhya.modo, config.sankhya.url, cred.usuario, cred.senha, cred.token, cred.appkey, cred.clientId, cred.clientSecret]);
  return `${empresaId}:${createHash('sha256').update(base).digest('hex')}`;
}

export function montarSql(sql: string, busca: string): string {
  if (!sql.trim()) throw new ErroErp('Informe a consulta SQL.');
  if (!sql.includes('{busca}')) throw new ErroErp('A consulta SQL precisa usar {busca} no lugar do texto procurado.');
  // Comentários de linha ficam de fora: o serviço do Sankhya recebe uma linha só em alguns ambientes
  const semComentarios = sql
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n')
    .trim()
    .replace(/;\s*$/, '');
  if (/;/.test(semComentarios)) throw new ErroErp('Use uma consulta só (sem ";" no meio).');
  if (!/^\s*(select|with)\b/i.test(semComentarios)) throw new ErroErp('A consulta precisa começar com SELECT (ou WITH).');
  return semComentarios.replaceAll('{busca}', buscaParaSql(busca));
}

function urlServico(config: ConfigErp, servico: string, sessao: Sessao): string {
  const base = config.sankhya.modo === 'direto' ? `${config.sankhya.url.replace(/\/+$/, '')}/mge/service.sbr` : `${GATEWAY}/gateway/v1/mge/service.sbr`;
  const url = `${base}?serviceName=${servico}&outputType=json`;
  return sessao.tipo === 'jsession' ? `${url}&mgeSession=${encodeURIComponent(sessao.valor)}` : url;
}

/** Mensagem de status do Sankhya (às vezes vem em base64) */
function mensagemSankhya(corpo: unknown): string {
  const msg = String((corpo as { statusMessage?: unknown } | null)?.statusMessage ?? '').trim();
  if (/^[A-Za-z0-9+/=\s]{16,}$/.test(msg)) {
    const decodificada = Buffer.from(msg, 'base64').toString('utf8');
    if (/^[\p{L}\p{N}\p{P}\p{Zs}\n]+$/u.test(decodificada)) return decodificada.trim();
  }
  return msg;
}

const basicAuth = (id: string, segredo: string) => Buffer.from(`${id}:${segredo}`).toString('base64');

/** Tira de um texto de erro qualquer credencial que o Sankhya tenha devolvido (nunca mostrar segredo na tela) */
function semSegredos(texto: string, cred: CredenciaisErp): string {
  const valores: string[] = Object.values(cred).filter((v): v is string => typeof v === 'string' && v.length >= 4);
  if (cred.clientId && cred.clientSecret) valores.push(basicAuth(cred.clientId, cred.clientSecret));
  return valores.sort((a, b) => b.length - a.length).reduce((t, v) => t.split(v).join('***'), texto);
}

async function entrar(config: ConfigErp, cred: CredenciaisErp): Promise<Sessao> {
  const { modo } = config.sankhya;
  if (modo === 'gateway') {
    if (!cred.token || !cred.appkey || !cred.usuario || !cred.senha) throw new ErroErp('Informe token, appkey, usuário e senha do Sankhya.');
    const r = await chamarErp(`${GATEWAY}/login`, {
      method: 'POST',
      headers: { token: cred.token, appkey: cred.appkey, username: cred.usuario, password: cred.senha },
    });
    const token = (r.corpo as { bearerToken?: string } | null)?.bearerToken;
    if (r.status >= 400 || !token) throw new ErroErp(`O Sankhya recusou o login (HTTP ${r.status}): ${semSegredos(trecho(r.texto), cred) || 'sem detalhes'}`);
    return { tipo: 'bearer', valor: token, expira: Date.now() + SESSAO_MS };
  }
  if (modo === 'oauth') {
    if (!cred.token || !cred.clientId || !cred.clientSecret) throw new ErroErp('Informe X-Token, client ID e client secret do Sankhya.');
    const url = `${GATEWAY}/authenticate`;
    const tipoForm = 'application/x-www-form-urlencoded';
    // Formato da collection: client ID/secret em Basic Auth. Contas antigas aceitam só no corpo: tenta uma vez.
    let r = await chamarErp(url, {
      method: 'POST',
      headers: { 'Content-Type': tipoForm, 'X-Token': cred.token, Authorization: `Basic ${basicAuth(cred.clientId, cred.clientSecret)}` },
      body: 'grant_type=client_credentials',
    });
    if (r.status === 400 || r.status === 401) {
      r = await chamarErp(url, {
        method: 'POST',
        headers: { 'Content-Type': tipoForm, 'X-Token': cred.token },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: cred.clientId, client_secret: cred.clientSecret }).toString(),
      });
    }
    const c = r.corpo as { access_token?: string; expires_in?: number } | null;
    if (r.status >= 400 || !c?.access_token) throw new ErroErp(`O Sankhya recusou o login (HTTP ${r.status}): ${semSegredos(trecho(r.texto), cred) || 'sem detalhes'}`);
    const validade = c.expires_in ? Math.max(60, c.expires_in - 60) * 1000 : SESSAO_MS;
    return { tipo: 'bearer', valor: c.access_token, expira: Date.now() + validade, xToken: cred.token };
  }
  if (!config.sankhya.url) throw new ErroErp('Informe o endereço do servidor Sankhya (ex.: http://10.0.0.5:8180).');
  if (!cred.usuario || !cred.senha) throw new ErroErp('Informe o usuário e a senha do Sankhya.');
  const r = await chamarErp(`${config.sankhya.url.replace(/\/+$/, '')}/mge/service.sbr?serviceName=MobileLoginSP.login&outputType=json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ serviceName: 'MobileLoginSP.login', requestBody: { NOMUSU: { $: cred.usuario }, INTERNO: { $: cred.senha }, KEEPCONNECTED: { $: 'S' } } }),
  });
  const id = (r.corpo as { responseBody?: { jsessionid?: { $?: string } } } | null)?.responseBody?.jsessionid?.$;
  if (!id) throw new ErroErp(`O Sankhya recusou o login: ${semSegredos(mensagemSankhya(r.corpo) || trecho(r.texto), cred) || `HTTP ${r.status}`}`);
  return { tipo: 'jsession', valor: id, expira: Date.now() + SESSAO_MS };
}

type RespostaServico = { status?: string; statusMessage?: unknown; responseBody?: unknown };

async function postarServico(config: ConfigErp, sessao: Sessao, servico: string, requestBody: object) {
  const cabecalhos: Record<string, string> = { 'Content-Type': 'application/json' };
  if (sessao.tipo === 'bearer') cabecalhos.Authorization = `Bearer ${sessao.valor}`;
  else cabecalhos.Cookie = `JSESSIONID=${sessao.valor}`;
  if (sessao.xToken) cabecalhos['X-Token'] = sessao.xToken;
  return chamarErp(urlServico(config, servico, sessao), {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify({ serviceName: servico, requestBody }),
  });
}

const sessaoVencida = (status: number, corpo: unknown) => status === 401 || (corpo as RespostaServico | null)?.status === '3';
const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ehRecusaPorPermissao = (t: string) => /permiss|acesso negado|nao autorizado/.test(semAcento(t));

/** Sessão guardada da empresa (ou um login novo quando venceu ou quando renovar = true) */
async function obterSessao(empresaId: number, config: ConfigErp, cred: CredenciaisErp, renovar = false): Promise<Sessao> {
  const chave = chaveSessao(empresaId, config, cred);
  let sessao = sessoes.get(chave);
  if (renovar || !sessao || sessao.expira < Date.now()) {
    sessao = await entrar(config, cred);
    sessoes.set(chave, sessao);
  }
  return sessao;
}

/**
 * Chama um serviço do Sankhya com a sessão guardada (entra de novo uma vez se ela venceu antes da hora).
 * Devolve o responseBody. status ≠ '1' → ErroErp com a mensagem do Sankhya; recusa por permissão → ErroSemPermissao.
 */
export async function chamarServico(
  empresaId: number,
  config: ConfigErp,
  cred: CredenciaisErp,
  servico: string,
  requestBody: object,
  rotulo = `a chamada ${servico}`,
): Promise<unknown> {
  let r = await postarServico(config, await obterSessao(empresaId, config, cred), servico, requestBody);
  if (sessaoVencida(r.status, r.corpo)) r = await postarServico(config, await obterSessao(empresaId, config, cred, true), servico, requestBody);

  const corpo = r.corpo as RespostaServico | null;
  if (r.status >= 400 && !corpo) throw new ErroErp(`O Sankhya respondeu HTTP ${r.status}: ${semSegredos(trecho(r.texto), cred) || 'sem detalhes'}`);
  if (!corpo || corpo.status !== '1') {
    const motivo = semSegredos(mensagemSankhya(corpo) || trecho(r.texto), cred) || 'sem detalhes';
    const mensagem = `O Sankhya recusou ${rotulo}: ${motivo}`;
    throw ehRecusaPorPermissao(motivo) ? new ErroSemPermissao(mensagem) : new ErroErp(mensagem);
  }
  return corpo.responseBody;
}

const LIMITE_FOTO = 5 * 1024 * 1024;

/** Foto do cadastro do produto (campo IMAGEM). null = sem foto. O código já chega validado (só dígitos). */
export async function baixarImagemSankhya(empresaId: number, config: ConfigErp, cred: CredenciaisErp, codProd: string): Promise<Buffer | null> {
  const base = config.sankhya.modo === 'direto' ? `${config.sankhya.url.replace(/\/+$/, '')}/mge` : `${GATEWAY}/gateway/v1/mge`;
  const baixar = (sessao: Sessao) => {
    const cabecalhos: Record<string, string> = sessao.tipo === 'bearer' ? { Authorization: `Bearer ${sessao.valor}` } : { Cookie: `JSESSIONID=${sessao.valor}` };
    if (sessao.xToken) cabecalhos['X-Token'] = sessao.xToken;
    return baixarErp(`${base}/Produto@IMAGEM@CODPROD=${codProd}.dbimage`, cabecalhos, LIMITE_FOTO);
  };
  let r = await baixar(await obterSessao(empresaId, config, cred));
  if (r.status === 401) r = await baixar(await obterSessao(empresaId, config, cred, true));
  if (r.status === 404) return null;
  if (r.status >= 400) throw new ErroErp(`O Sankhya não entregou a foto (HTTP ${r.status}).`);
  return r.dados;
}

/** Registros do loadRecords (entities.entity com f0..fn, ou um objeto só quando há 1 registro) → objetos por nome de campo */
export function lerRegistros(responseBody: unknown): Record<string, string | null>[] {
  type Campo = { name?: unknown };
  const ent = (responseBody as { entities?: { metadata?: { fields?: { field?: Campo | Campo[] } }; entity?: unknown } } | null)?.entities;
  if (!ent) return [];
  const campos = ent.metadata?.fields?.field;
  const nomes = (Array.isArray(campos) ? campos : campos ? [campos] : []).map((c) => String(c.name ?? '').toUpperCase());
  const brutos = ent.entity;
  const registros = (Array.isArray(brutos) ? brutos : brutos ? [brutos] : []) as Record<string, { $?: unknown } | undefined>[];
  return registros.map((r) => Object.fromEntries(nomes.map((n, i) => [n, r[`f${i}`]?.$ === undefined ? null : String(r[`f${i}`]!.$)])));
}

export type ParametroSankhya = { valor: string | number; tipo: 'S' | 'I' | 'D' | 'F' };

type Registro = Record<string, string | null>;

// O loadRecords devolve 50 linhas por página e avisa em hasMoreResult se há mais
const MAX_PAGINAS = 40;
const PAGINAS_JUNTAS = 4;

async function carregarPagina(
  empresaId: number,
  config: ConfigErp,
  cred: CredenciaisErp,
  entidade: string,
  campos: string[],
  expressao: string,
  parametros: ParametroSankhya[],
  pagina: number,
): Promise<{ registros: Registro[]; temMais: boolean }> {
  const corpo = await chamarServico(
    empresaId,
    config,
    cred,
    'CRUDServiceProvider.loadRecords',
    {
      dataSet: {
        rootEntity: entidade,
        includePresentationFields: 'N',
        offsetPage: String(pagina),
        criteria: { expression: { $: expressao }, parameter: parametros.map((p) => ({ $: String(p.valor), type: p.tipo })) },
        entity: { fieldset: { list: campos.join(',') } },
      },
    },
    `a leitura de ${entidade}`,
  );
  const mais = (corpo as { entities?: { hasMoreResult?: unknown } } | null)?.entities?.hasMoreResult;
  return { registros: lerRegistros(corpo), temMais: String(mais) === 'true' };
}

/** Lê as páginas em ordem até acabar ou chegar em maxPaginas (temMais = sobrou registro sem ler) */
async function carregarAte(maxPaginas: number, ...consulta: Parameters<typeof carregarRegistros>): Promise<{ registros: Registro[]; temMais: boolean }> {
  const primeira = await carregarPagina(...consulta, 0);
  const registros = [...primeira.registros];
  let temMais = primeira.temMais;
  for (let inicio = 1; temMais && inicio < maxPaginas; inicio += PAGINAS_JUNTAS) {
    const numeros = Array.from({ length: Math.min(PAGINAS_JUNTAS, maxPaginas - inicio) }, (_, i) => inicio + i);
    for (const p of await Promise.all(numeros.map((n) => carregarPagina(...consulta, n)))) {
      if (!temMais) break;
      registros.push(...p.registros);
      temMais = p.temMais;
    }
  }
  return { registros, temMais };
}

/**
 * CRUDServiceProvider.loadRecords, todas as páginas: valores sempre como parâmetros ("?"), nunca dentro da expressão.
 * Registros demais viram erro: um saldo somado pela metade seria pior do que nenhum.
 */
export async function carregarRegistros(
  empresaId: number,
  config: ConfigErp,
  cred: CredenciaisErp,
  entidade: string,
  campos: string[],
  expressao: string,
  parametros: ParametroSankhya[],
): Promise<Registro[]> {
  const { registros, temMais } = await carregarAte(MAX_PAGINAS, empresaId, config, cred, entidade, campos, expressao, parametros);
  if (temMais) throw new ErroErp(`O Sankhya devolveu registros demais em ${entidade}. Refine a busca.`);
  return registros;
}

const marcadores = (n: number) => Array.from({ length: n }, () => '?').join(', ');
const hojeSankhya = () => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());

// Busca genérica ("cabo" acha quase mil itens): até 20 páginas de produtos e o saldo deles em lotes de códigos
const MAX_PAGINAS_PRODUTO = 20;
const CODIGOS_POR_LOTE = 100;

const dataIso = (d: string | null) => (d ?? '').slice(0, 10).split('/').reverse().join('-');

/**
 * Preço vigente por produto e tabela (CODTAB). Cada versão (NUTAB) guarda só os produtos que mudaram, então vale a
 * versão vigente mais nova em que o produto aparece. Tabela derivada (CODTABORIG + PERCENTUAL): sem preço próprio,
 * é o preço da origem com o percentual.
 */
async function lerPrecos(empresaId: number, config: ConfigErp, cred: CredenciaisErp, codigos: string[]): Promise<(codigo: string, codTab: string) => number | null> {
  const [versoes, excecoes] = await Promise.all([
    carregarRegistros(empresaId, config, cred, 'TabelaPreco', ['NUTAB', 'CODTAB', 'DTVIGOR', 'CODTABORIG', 'PERCENTUAL'], 'this.DTVIGOR <= ?', [{ valor: hojeSankhya(), tipo: 'D' }]),
    carregarRegistros(empresaId, config, cred, 'Excecao', ['CODPROD', 'NUTAB', 'VLRVENDA'], `this.CODPROD IN (${marcadores(codigos.length)})`, codigos.map((c) => ({ valor: c, tipo: 'I' }) as const)),
  ]);
  const novasPrimeiro = [...versoes].sort((a, b) => dataIso(b.DTVIGOR).localeCompare(dataIso(a.DTVIGOR)) || Number(b.NUTAB) - Number(a.NUTAB));
  const valores = new Map(excecoes.map((x) => [`${x.NUTAB}:${x.CODPROD}`, lerNumero(x.VLRVENDA)]));

  const preco = (codigo: string, codTab: string, visitadas: string[] = []): number | null => {
    const daTabela = novasPrimeiro.filter((v) => v.CODTAB === codTab);
    const propria = daTabela.find((v) => valores.has(`${v.NUTAB}:${codigo}`));
    if (propria) {
      const valor = valores.get(`${propria.NUTAB}:${codigo}`) ?? null;
      return valor !== null && valor > 0 ? valor : null;
    }
    const origem = daTabela[0]?.CODTABORIG;
    const percentual = lerNumero(daTabela[0]?.PERCENTUAL);
    if (!origem || origem === codTab || percentual === null || visitadas.includes(origem)) return null;
    const base = preco(codigo, origem, [...visitadas, codTab]);
    return base === null ? null : Math.round(base * (100 + percentual)) / 100;
  };
  return preco;
}

/** Leitura do Estoque nas filiais exibidas: as da configuração; sem nenhuma marcada, as filiais do painel com código numérico */
function leitorDeEstoque(empresaId: number, config: ConfigErp, cred: CredenciaisErp, nomesFiliais: Record<string, string>) {
  const exibidas = config.sankhya.filiais.length ? config.sankhya.filiais : Object.keys(nomesFiliais).filter((c) => /^\d{1,6}$/.test(c));
  return (codigos: string[], filtro = '') =>
    carregarRegistros(
      empresaId,
      config,
      cred,
      'Estoque',
      ['CODPROD', 'CODEMP', 'ESTOQUE', 'RESERVADO'],
      `this.CODPROD IN (${marcadores(codigos.length)})${exibidas.length ? ` AND this.CODEMP IN (${marcadores(exibidas.length)})` : ''}${filtro}`,
      [...codigos, ...exibidas].map((c) => ({ valor: c, tipo: 'I' }) as const),
    );
}

/** Registros de Produto → produtos com saldo por filial e o preço vigente de cada tabela */
async function detalharProdutos(empresaId: number, config: ConfigErp, cred: CredenciaisErp, base: Registro[], nomesFiliais: Record<string, string>): Promise<ProdutoErp[]> {
  const lerEstoque = leitorDeEstoque(empresaId, config, cred, nomesFiliais);
  const codigos = base.map((r) => r.CODPROD!);

  const estoques = await lerEstoque(codigos);
  const porProduto = new Map<string, Map<string, number>>();
  for (const e of estoques) {
    if (!e.CODPROD || !e.CODEMP) continue;
    const emps = porProduto.get(e.CODPROD) ?? new Map<string, number>();
    emps.set(e.CODEMP, (emps.get(e.CODEMP) ?? 0) + (lerNumero(e.ESTOQUE) ?? 0) - (lerNumero(e.RESERVADO) ?? 0));
    porProduto.set(e.CODPROD, emps);
  }

  const precoDe = config.tabelas.some((t) => t.codTab) ? await lerPrecos(empresaId, config, cred, codigos) : () => null;

  return base.map((r) => {
    const codigo = r.CODPROD!;
    const emps = [...(porProduto.get(codigo) ?? new Map<string, number>()).entries()].sort((a, b) => Number(a[0]) - Number(b[0]));
    const estoquePorFilial = emps.map(([cod, quantidade]) => ({ codigo: cod, nome: nomeFilial(cod, nomesFiliais), quantidade }));
    const p: ProdutoErp = {
      codigo,
      nome: r.DESCRPROD || codigo,
      unidade: r.CODVOL || null,
      estoque: estoquePorFilial.reduce((s, f) => s + f.quantidade, 0),
      precos: {},
      estoquePorFilial,
    };
    for (const t of config.tabelas) p.precos[t.codigo] = t.codTab ? precoDe(codigo, String(t.codTab)) : null;
    return p;
  });
}

/** Produtos ativos pelos códigos, de uma vez (salvar orçamento) */
export async function lerProdutosSankhya(empresaId: number, config: ConfigErp, cred: CredenciaisErp, codigos: string[], nomesFiliais: Record<string, string>): Promise<ProdutoErp[]> {
  const base = await carregarRegistros(empresaId, config, cred, 'Produto', ['CODPROD', 'DESCRPROD', 'CODVOL'], `this.ATIVO = 'S' AND this.CODPROD IN (${marcadores(codigos.length)})`, codigos.map((c) => ({ valor: c, tipo: 'I' }) as const));
  return base.length ? detalharProdutos(empresaId, config, cred, base, nomesFiliais) : [];
}

/** Leitura sem SQL: Produto (ativos), Estoque (estoque − reservado por CODEMP) e preço vigente de cada tabela com CODTAB */
export async function consultarSankhyaServicos(
  empresaId: number,
  config: ConfigErp,
  cred: CredenciaisErp,
  busca: string,
  nomesFiliais: Record<string, string> = {},
): Promise<ResultadoConsulta> {
  const termo = buscaParaSql(busca);
  const palavras = palavrasDaBusca(busca);
  const formas = palavras.map(formasDaPalavra);
  const likes = formas.flat().map((p) => ({ valor: `%${p}%`, tipo: 'S' }) as const);
  const noNome = formas
    .map((f) => f.map(() => 'UPPER(this.DESCRPROD) LIKE ?').join(' OR '))
    .map((f) => (f.includes(' OR ') ? `(${f})` : f))
    .join(' AND ');
  const numerico = /^\d{1,10}$/.test(termo);
  const { registros, temMais: totalParcial } = await carregarAte(
    MAX_PAGINAS_PRODUTO,
    empresaId,
    config,
    cred,
    'Produto',
    ['CODPROD', 'DESCRPROD', 'CODVOL'],
    numerico ? `this.ATIVO = 'S' AND (this.CODPROD = ? OR ${noNome})` : `this.ATIVO = 'S' AND ${noNome}`,
    numerico ? [{ valor: termo, tipo: 'I' }, ...likes] : likes,
  );
  // Nome que começa com o texto procurado primeiro ("cabo": CABO PP antes de ALICATE ... CABO), depois com a primeira palavra, depois ordem alfabética
  const comeca = (r: Registro) => {
    const nome = semAcento(r.DESCRPROD ?? '');
    if (nome.startsWith(semAcento(termo))) return 0;
    return nome.startsWith(semAcento(palavras[0])) ? 1 : 2;
  };
  const achados = [...new Map(registros.filter((r) => r.CODPROD).map((r) => [r.CODPROD!, r])).values()].sort(
    (a, b) => comeca(a) - comeca(b) || (a.DESCRPROD ?? '').localeCompare(b.DESCRPROD ?? '', 'pt-BR'),
  );
  if (!achados.length) return { produtos: [], total: 0 };

  const lerEstoque = leitorDeEstoque(empresaId, config, cred, nomesFiliais);

  // Mais achados do que cabem na resposta: descobre quais têm saldo para eles virem primeiro
  let base = achados;
  if (achados.length > config.maxResultados) {
    const saldo = new Map<string, number>();
    for (let i = 0; i < achados.length; i += CODIGOS_POR_LOTE * PAGINAS_JUNTAS) {
      const lotes = Array.from({ length: PAGINAS_JUNTAS }, (_, n) => achados.slice(i + n * CODIGOS_POR_LOTE, i + (n + 1) * CODIGOS_POR_LOTE).map((r) => r.CODPROD!)).filter((l) => l.length);
      for (const linhas of await Promise.all(lotes.map((l) => lerEstoque(l, ' AND this.ESTOQUE > 0 AND (this.RESERVADO IS NULL OR this.ESTOQUE > this.RESERVADO)')))) {
        for (const e of linhas) if (e.CODPROD) saldo.set(e.CODPROD, (saldo.get(e.CODPROD) ?? 0) + (lerNumero(e.ESTOQUE) ?? 0) - (lerNumero(e.RESERVADO) ?? 0));
      }
    }
    base = ordenarProdutos(achados.map((r) => ({ registro: r, codigo: r.CODPROD!, estoque: saldo.get(r.CODPROD!) ?? 0 })), termo)
      .slice(0, config.maxResultados)
      .map((x) => x.registro);
  }
  const produtos = await detalharProdutos(empresaId, config, cred, base, nomesFiliais);
  return { produtos: ordenarProdutos(produtos, termo), total: achados.length, ...(totalParcial ? { totalParcial } : {}), amostra: { servicos: true, primeiroRegistro: base[0] } };
}

type CorpoConsulta = { fieldsMetadata?: { name?: string }[]; rows?: unknown[][] } | null;

async function consultarSankhyaSql(empresaId: number, config: ConfigErp, cred: CredenciaisErp, busca: string, nomesFiliais: Record<string, string>): Promise<ResultadoConsulta> {
  const sql = montarSql(config.sankhya.sql, busca);
  const corpo = (await chamarServico(empresaId, config, cred, 'DbExplorerSP.executeQuery', { sql }, 'a consulta')) as CorpoConsulta;
  const colunas = (corpo?.fieldsMetadata ?? []).map((c) => String(c.name ?? ''));
  const linhas = corpo?.rows ?? [];
  return { produtos: mapearSankhya(colunas, linhas, config, nomesFiliais), amostra: { colunas, primeiraLinha: linhas[0] ?? null } };
}

// Empresas cujo Sankhya recusou o DbExplorerSP por permissão: usam os serviços por 1 h antes de tentar o SQL de novo
const gl = globalThis as unknown as { __leituraServicosSankhya?: Map<number, number> };
const usaServicosAte = (gl.__leituraServicosSankhya ??= new Map());
const UMA_HORA_MS = 3600 * 1000;

/** Esta empresa lê produtos pelos serviços (fixado, ou o SQL já foi recusado) */
export const lePorServicos = (empresaId: number, config: ConfigErp) =>
  config.sankhya.leitura === 'servicos' || ((config.sankhya.leitura ?? 'auto') === 'auto' && (usaServicosAte.get(empresaId) ?? 0) > Date.now());

/** Consulta de produtos: SQL, serviços padrão ou automático (SQL e, se recusado por permissão, serviços) */
export async function consultarSankhya(
  empresaId: number,
  config: ConfigErp,
  cred: CredenciaisErp,
  busca: string,
  nomesFiliais: Record<string, string> = {},
): Promise<ResultadoConsulta> {
  const leitura = config.sankhya.leitura ?? 'auto';
  if (lePorServicos(empresaId, config)) {
    return consultarSankhyaServicos(empresaId, config, cred, busca, nomesFiliais);
  }
  try {
    return await consultarSankhyaSql(empresaId, config, cred, busca, nomesFiliais);
  } catch (e) {
    if (leitura !== 'auto' || !(e instanceof ErroSemPermissao)) throw e;
    usaServicosAte.set(empresaId, Date.now() + UMA_HORA_MS);
    return consultarSankhyaServicos(empresaId, config, cred, busca, nomesFiliais);
  }
}

/** Para os testes e para "Salvar": esquece as sessões abertas e o caminho de leitura desta empresa */
export function esquecerSessoesSankhya(empresaId: number) {
  for (const chave of sessoes.keys()) if (chave.startsWith(`${empresaId}:`)) sessoes.delete(chave);
  usaServicosAte.delete(empresaId);
}

export type ItemDiagnostico = { ok: boolean; mensagem: string };
export type DiagnosticoSankhya = { login: ItemDiagnostico; sql: ItemDiagnostico; servicos: ItemDiagnostico; orcamento: ItemDiagnostico };

const mensagemDe = (e: unknown) => (e instanceof ErroErp ? e.message : `Falha inesperada: ${(e as Error).message}`);

/** Parâmetros do orçamento preenchidos para o modo atual (sem chamar o Sankhya) */
export function diagnosticoOrcamento(config: ConfigErp, nomesFiliais: Record<string, string> = {}): ItemDiagnostico {
  const o = config.sankhya.orcamento;
  const top = o.modoTeste ? o.topTeste : o.topOrcamento;
  if (!top) return { ok: false, mensagem: o.modoTeste ? 'Preencha a TOP de teste para fazer orçamentos em modo de teste.' : 'Preencha a TOP de orçamento.' };
  const filiaisComCodigo = Object.keys(nomesFiliais).filter((c) => /^\d{1,6}$/.test(c));
  if (!o.empresaPadrao && !filiaisComCodigo.length) {
    return { ok: false, mensagem: 'Informe a empresa padrão do orçamento (CODEMP) ou o código das filiais em Configurações → Filiais.' };
  }
  return { ok: true, mensagem: `Orçamentos vão para a TOP ${top}${o.modoTeste ? ' (modo de teste)' : ''}. A gravação é conferida no primeiro orçamento.` };
}

async function diagnosticarSql(empresaId: number, config: ConfigErp, cred: CredenciaisErp): Promise<ItemDiagnostico> {
  const liberado = { ok: true, mensagem: 'Consultas SQL liberadas (DbExplorerSP).' };
  try {
    await chamarServico(empresaId, config, cred, 'DbExplorerSP.executeQuery', { sql: 'SELECT 1 FROM DUAL' }, 'a consulta SQL');
    return liberado;
  } catch (e) {
    if (e instanceof ErroSemPermissao) return { ok: false, mensagem: `Sem permissão para consultas SQL (DbExplorerSP): ${e.message} A leitura automática usa os serviços padrão.` };
    // Banco que não é Oracle não tem DUAL: tenta sem
    try {
      await chamarServico(empresaId, config, cred, 'DbExplorerSP.executeQuery', { sql: 'SELECT 1' }, 'a consulta SQL');
      return liberado;
    } catch (e2) {
      return { ok: false, mensagem: mensagemDe(e2) };
    }
  }
}

/** Botão "Testar": login, SQL, serviços de leitura e parâmetros do orçamento. Nunca lança e nunca grava nada no Sankhya. */
export async function diagnosticarSankhya(empresaId: number, config: ConfigErp, cred: CredenciaisErp, nomesFiliais: Record<string, string> = {}): Promise<DiagnosticoSankhya> {
  const orcamento = diagnosticoOrcamento(config, nomesFiliais);
  try {
    await obterSessao(empresaId, config, cred, true);
  } catch (e) {
    const naoTestado = { ok: false, mensagem: 'Não testado: o login falhou.' };
    return { login: { ok: false, mensagem: mensagemDe(e) }, sql: naoTestado, servicos: { ...naoTestado }, orcamento };
  }
  const sql = await diagnosticarSql(empresaId, config, cred);
  const servicos = await carregarPagina(empresaId, config, cred, 'Produto', ['CODPROD'], "this.ATIVO = 'S'", [], 0).then(
    () => ({ ok: true, mensagem: 'Serviços de leitura liberados (CRUDServiceProvider.loadRecords).' }),
    (e) => ({ ok: false, mensagem: mensagemDe(e) }),
  );
  return { login: { ok: true, mensagem: 'Login aceito pelo Sankhya.' }, sql, servicos, orcamento };
}
