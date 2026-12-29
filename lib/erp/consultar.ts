import type { Prisma, TipoIntegracaoErp } from '@prisma/client';
import { cifrar, decifrar } from '../cripto';
import { prisma } from '../prisma';
import { erroAmigavel } from './erroAmigavel';
import { limparBusca, lerConfig, ordenarProdutos } from './mapear';
import { consultarRest } from './rest';
import { consultarSankhya, lePorServicos, lerProdutosSankhya } from './sankhya';
import { CHAVES_CREDENCIAIS_ERP, ErroErp, type ConfigErp, type CredenciaisErp, type ProdutoErp, type ResultadoConsulta } from './tipos';

// Ponto único de consulta ao ERP (tela de estoque, fluxo do bot, simulador, botão "Testar").
// Ao vivo, com cache curto por empresa + texto buscado para não sobrecarregar o ERP.

type Entrada = { quando: number; resultado: ResultadoConsulta };
const g = globalThis as unknown as { __cacheErp?: Map<string, Entrada> };
const cache = (g.__cacheErp ??= new Map());
const MAX_CACHE = 500;

export function limparCacheErp(empresaId: number) {
  for (const chave of cache.keys()) if (chave.startsWith(`${empresaId}:`)) cache.delete(chave);
}

/** Credenciais gravadas → valores em claro (só no servidor) */
export function decifrarCredenciais(valor: unknown): CredenciaisErp {
  const r: CredenciaisErp = {};
  if (!valor || typeof valor !== 'object') return r;
  for (const chave of CHAVES_CREDENCIAIS_ERP) {
    const v = (valor as Record<string, unknown>)[chave];
    if (typeof v === 'string' && v) r[chave] = decifrar(v);
  }
  return r;
}

/** Mescla as credenciais da tela com as gravadas: vazio mantém, "-" apaga, o resto é cifrado */
export function mesclarCredenciaisErp(atual: unknown, novas: unknown): Record<string, string> {
  const base: Record<string, string> = {};
  if (atual && typeof atual === 'object') {
    for (const chave of CHAVES_CREDENCIAIS_ERP) {
      const v = (atual as Record<string, unknown>)[chave];
      if (typeof v === 'string' && v) base[chave] = v;
    }
  }
  if (novas && typeof novas === 'object') {
    for (const chave of CHAVES_CREDENCIAIS_ERP) {
      const v = (novas as Record<string, unknown>)[chave];
      if (typeof v !== 'string' || !v.trim()) continue;
      if (v.trim() === '-') delete base[chave];
      else base[chave] = cifrar(v.trim());
    }
  }
  return base;
}

/** CODEMP (Filial.codigo) → nome da filial, para o estoque por filial do Sankhya */
export async function nomesFiliaisErp(empresaId: number): Promise<Record<string, string>> {
  const filiais = await prisma.filial.findMany({ where: { empresaId }, select: { codigo: true, nome: true } });
  return Object.fromEntries(filiais.map((f) => [f.codigo.trim(), f.nome]));
}

export async function executarConsulta(
  empresaId: number,
  tipo: TipoIntegracaoErp,
  config: ConfigErp,
  cred: CredenciaisErp,
  busca: string,
): Promise<ResultadoConsulta> {
  const texto = limparBusca(busca);
  const r = tipo === 'SANKHYA' ? await consultarSankhya(empresaId, config, cred, texto, await nomesFiliaisErp(empresaId)) : await consultarRest(config, cred, texto);
  return { ...r, total: r.total ?? r.produtos.length, produtos: ordenarProdutos(r.produtos, texto).slice(0, config.maxResultados) };
}

/**
 * Consulta o ERP configurado da empresa. Lança ErroErp com mensagem para o usuário
 * (integração desligada, ERP fora do ar, mapeamento errado...).
 * limite: quantos produtos trazer; sem ele vale o máximo configurado para o WhatsApp.
 */
export async function consultarErp(empresaId: number, busca: string, opcoes: { semCache?: boolean; limite?: number } = {}): Promise<ResultadoConsulta & { config: ConfigErp }> {
  const integracao = await prisma.integracaoErp.findUnique({ where: { empresaId } });
  if (!integracao || !integracao.ativo) throw new ErroErp('A integração com o ERP não está ligada (Configurações → Integração ERP).');
  const config = lerConfig(integracao.config);
  const limite = opcoes.limite ?? config.maxResultados;
  const texto = limparBusca(busca);

  const chave = `${empresaId}:${limite}:${texto.toUpperCase()}`;
  const guardado = cache.get(chave);
  if (!opcoes.semCache && guardado && config.cacheMinutos > 0 && Date.now() - guardado.quando < config.cacheMinutos * 60000) {
    return { ...guardado.resultado, doCache: true, config };
  }

  try {
    const resultado = await executarConsulta(empresaId, integracao.tipo, { ...config, maxResultados: limite }, decifrarCredenciais(integracao.credenciais), texto);
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(chave, { quando: Date.now(), resultado });
    if (integracao.ultimoErro) await prisma.integracaoErp.update({ where: { empresaId }, data: { ultimoErro: null } });
    return { ...resultado, config };
  } catch (e) {
    const mensagem = e instanceof ErroErp ? e.message : `Falha inesperada na consulta ao ERP: ${(e as Error).message}`;
    await prisma.integracaoErp.update({ where: { empresaId }, data: { ultimoErro: mensagem.slice(0, 500) } }).catch(() => {});
    throw e instanceof ErroErp ? e : new ErroErp(mensagem);
  }
}

/** Produtos pelos códigos exatos, com preço e saldo de agora (sem cache): base do orçamento feito no painel. */
export async function produtosPorCodigo(empresaId: number, codigos: string[]): Promise<{ produtos: Map<string, ProdutoErp>; config: ConfigErp }> {
  const integracao = await prisma.integracaoErp.findUnique({ where: { empresaId } });
  if (!integracao || !integracao.ativo) throw new ErroErp('A integração com o ERP não está ligada (Configurações → Integração ERP).');
  const config = lerConfig(integracao.config);
  const mapa = (lista: ProdutoErp[]) => ({ produtos: new Map(lista.map((p) => [p.codigo, p])), config });
  if (integracao.tipo === 'SANKHYA' && lePorServicos(empresaId, config)) {
    return mapa(await lerProdutosSankhya(empresaId, config, decifrarCredenciais(integracao.credenciais), codigos, await nomesFiliaisErp(empresaId)));
  }
  // SQL livre ou API REST só sabem buscar por texto: uma consulta por código
  const achados: ProdutoErp[] = [];
  for (let i = 0; i < codigos.length; i += 4) {
    const lote = codigos.slice(i, i + 4);
    const respostas = await Promise.all(lote.map((c) => consultarErp(empresaId, c, { semCache: true, limite: 30 })));
    respostas.forEach((r, n) => achados.push(...r.produtos.filter((p) => p.codigo === lote[n])));
  }
  return mapa(achados);
}

/** A conexão com o ERP (credenciais, SQL, códigos) é configurada só pelo administrador da plataforma */
export const SO_ADMIN = 'Só o administrador da plataforma altera a conexão com o ERP.';

/**
 * Configuração da empresa para a tela (sem segredos).
 * completa = super admin: vê a configuração técnica. Os demais recebem só o status e o erro traduzido.
 */
export async function integracaoPublica(empresaId: number, completa: boolean) {
  const i = await prisma.integracaoErp.findUnique({ where: { empresaId } });
  const status = {
    tipo: i?.tipo ?? 'REST',
    ativo: i?.ativo ?? false,
    ultimoTesteEm: i?.ultimoTesteEm ?? null,
    ultimoErroAmigavel: erroAmigavel(i?.ultimoErro ?? null),
    atualizadoEm: i?.atualizadoEm ?? null,
  };
  if (!completa) return { completa: false as const, ...status };
  const credenciais = (i?.credenciais ?? {}) as Prisma.JsonObject;
  return {
    completa: true as const,
    ...status,
    config: lerConfig(i?.config),
    credenciaisPreenchidas: CHAVES_CREDENCIAIS_ERP.filter((c) => typeof credenciais[c] === 'string' && Boolean(credenciais[c])),
    ultimoErro: i?.ultimoErro ?? null,
  };
}
