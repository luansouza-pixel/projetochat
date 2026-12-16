import { createHash } from 'crypto';
import { chamarErp, trecho } from './http';
import { buscaParaSql, mapearSankhya } from './mapear';
import { ErroErp, type ConfigErp, type CredenciaisErp, type ResultadoConsulta } from './tipos';

// Conector Sankhya: login (gateway com token + appkey, gateway OAuth ou servidor direto)
// e consulta SQL pelo serviço DbExplorerSP.executeQuery. Só leitura.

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
  if (!id) throw new ErroErp(`O Sankhya recusou o login: ${mensagemSankhya(r.corpo) || trecho(r.texto) || `HTTP ${r.status}`}`);
  return { tipo: 'jsession', valor: id, expira: Date.now() + SESSAO_MS };
}

type RespostaConsulta = { status?: string; responseBody?: { fieldsMetadata?: { name?: string }[]; rows?: unknown[][] } };

async function executar(config: ConfigErp, sessao: Sessao, sql: string) {
  const cabecalhos: Record<string, string> = { 'Content-Type': 'application/json' };
  if (sessao.tipo === 'bearer') cabecalhos.Authorization = `Bearer ${sessao.valor}`;
  else cabecalhos.Cookie = `JSESSIONID=${sessao.valor}`;
  if (sessao.xToken) cabecalhos['X-Token'] = sessao.xToken;
  return chamarErp(urlServico(config, 'DbExplorerSP.executeQuery', sessao), {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify({ serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql } }),
  });
}

const sessaoVencida = (status: number, corpo: unknown) => status === 401 || (corpo as RespostaConsulta | null)?.status === '3';

export async function consultarSankhya(empresaId: number, config: ConfigErp, cred: CredenciaisErp, busca: string): Promise<ResultadoConsulta> {
  const sql = montarSql(config.sankhya.sql, busca);
  const chave = chaveSessao(empresaId, config, cred);

  let sessao = sessoes.get(chave);
  if (!sessao || sessao.expira < Date.now()) {
    sessao = await entrar(config, cred);
    sessoes.set(chave, sessao);
  }
  let r = await executar(config, sessao, sql);
  // Sessão expirada no Sankhya antes da hora: entra de novo uma vez
  if (sessaoVencida(r.status, r.corpo)) {
    sessao = await entrar(config, cred);
    sessoes.set(chave, sessao);
    r = await executar(config, sessao, sql);
  }

  const corpo = r.corpo as RespostaConsulta | null;
  if (r.status >= 400 && !corpo) throw new ErroErp(`O Sankhya respondeu HTTP ${r.status}: ${trecho(r.texto) || 'sem detalhes'}`);
  if (!corpo || corpo.status !== '1') {
    const motivo = semSegredos(mensagemSankhya(corpo) || trecho(r.texto), cred) || 'sem detalhes';
    throw new ErroErp(`O Sankhya recusou a consulta: ${motivo}`);
  }
  const colunas = (corpo.responseBody?.fieldsMetadata ?? []).map((c) => String(c.name ?? ''));
  const linhas = corpo.responseBody?.rows ?? [];
  return { produtos: mapearSankhya(colunas, linhas, config), amostra: { colunas, primeiraLinha: linhas[0] ?? null } };
}

/** Para os testes e para "Salvar": esquece as sessões abertas desta empresa */
export function esquecerSessoesSankhya(empresaId: number) {
  for (const chave of sessoes.keys()) if (chave.startsWith(`${empresaId}:`)) sessoes.delete(chave);
}
