import { chamarErp, trecho } from './http';
import { mapearRest, pegarCaminho } from './mapear';
import { ErroErp, type ConfigErp, type CredenciaisErp, type ResultadoConsulta } from './tipos';

// Conector para uma API REST qualquer que devolve JSON. O mapeamento dos campos vem da tela.

export function montarRequisicaoRest(config: ConfigErp, cred: CredenciaisErp, busca: string): { url: string; init: RequestInit } {
  const r = config.rest;
  if (!r.url) throw new ErroErp('Informe a URL de busca da API.');
  const url = r.url.includes('{busca}') ? r.url.replaceAll('{busca}', encodeURIComponent(busca)) : r.url;

  const cabecalhos: Record<string, string> = { Accept: 'application/json' };
  if (r.autenticacao === 'bearer') {
    if (!cred.token) throw new ErroErp('Informe o token (Bearer) da API.');
    cabecalhos.Authorization = `Bearer ${cred.token}`;
  } else if (r.autenticacao === 'basic') {
    if (!cred.usuario || !cred.senha) throw new ErroErp('Informe o usuário e a senha da API.');
    cabecalhos.Authorization = `Basic ${Buffer.from(`${cred.usuario}:${cred.senha}`).toString('base64')}`;
  } else if (r.autenticacao === 'cabecalho') {
    if (!r.cabecalhoNome || !cred.cabecalhoValor) throw new ErroErp('Informe o nome e o valor do cabeçalho de autenticação.');
    cabecalhos[r.cabecalhoNome] = cred.cabecalhoValor;
  }

  const init: RequestInit = { method: r.metodo, headers: cabecalhos };
  if (r.metodo === 'POST') {
    // A busca entra já escapada para JSON (sem as aspas de fora), então não quebra o corpo
    const corpo = (r.corpo || '{"busca":"{busca}"}').replaceAll('{busca}', JSON.stringify(busca).slice(1, -1));
    try {
      JSON.parse(corpo);
    } catch {
      throw new ErroErp('O corpo do POST não é um JSON válido.');
    }
    cabecalhos['Content-Type'] = 'application/json';
    init.body = corpo;
  }
  return { url, init };
}

export async function consultarRest(config: ConfigErp, cred: CredenciaisErp, busca: string): Promise<ResultadoConsulta> {
  const { url, init } = montarRequisicaoRest(config, cred, busca);
  const resposta = await chamarErp(url, init);
  if (resposta.status === 401 || resposta.status === 403) throw new ErroErp(`A API recusou o acesso (HTTP ${resposta.status}). Confira a autenticação.`);
  if (resposta.status === 404) throw new ErroErp('A API respondeu 404: confira a URL de busca.');
  if (resposta.status >= 400) throw new ErroErp(`A API respondeu HTTP ${resposta.status}: ${trecho(resposta.texto) || 'sem detalhes'}`);
  if (resposta.corpo === null) throw new ErroErp(`A API não devolveu JSON: ${trecho(resposta.texto) || 'resposta vazia'}`);

  const produtos = mapearRest(resposta.corpo, config);
  const lista = pegarCaminho(resposta.corpo, config.rest.caminhoLista) as unknown[];
  return { produtos, amostra: lista[0] ?? null };
}
