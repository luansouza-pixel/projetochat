// Leitura/validação dos corpos de requisição usados por mais de uma rota.
import { ErroHttp, somenteDigitos, texto } from './api';
import { ehPermissaoValida, type Permissao } from './permissoes';
import { prisma } from './prisma';

type Corpo = Record<string, unknown> | undefined;

export function dadosFilial(body: Corpo, obrigatorio: boolean) {
  const cnpj = texto(body?.cnpj, { max: 30, nome: 'CNPJ' });
  const uf = texto(body?.uf, { max: 2, nome: 'UF' });
  return {
    nome: texto(body?.nome, { obrigatorio, max: 150, nome: 'Nome' }),
    codigo: texto(body?.codigo, { obrigatorio, max: 40, nome: 'Código' }),
    cnpj: cnpj === undefined ? undefined : somenteDigitos(cnpj),
    cidade: texto(body?.cidade, { max: 100, nome: 'Cidade' }),
    uf: uf?.toUpperCase(),
    endereco: texto(body?.endereco, { max: 300, nome: 'Endereço' }),
    ativa: typeof body?.ativa === 'boolean' ? body.ativa : undefined,
  };
}

export function listaPermissoes(valor: unknown): Permissao[] {
  if (!Array.isArray(valor)) throw new ErroHttp(400, 'Lista de permissões inválida.');
  const invalidas = valor.filter((p) => typeof p !== 'string' || !ehPermissaoValida(p));
  if (invalidas.length) throw new ErroHttp(400, `Permissões desconhecidas: ${invalidas.join(', ')}`);
  return [...new Set(valor as Permissao[])];
}

export function booleano(valor: unknown): boolean | undefined {
  return typeof valor === 'boolean' ? valor : undefined;
}

/** Garante que os ids informados pertencem à empresa (evita vazar dados entre empresas). */
export async function garantirDaEmpresa(
  tabela: 'filial' | 'departamento' | 'perfil' | 'fluxo',
  empresaId: number,
  ids: (number | null | undefined)[],
) {
  const unicos = [...new Set(ids.filter((i): i is number => typeof i === 'number'))];
  if (!unicos.length) return;
  const where = { id: { in: unicos }, empresaId };
  const total =
    tabela === 'filial'
      ? await prisma.filial.count({ where })
      : tabela === 'departamento'
        ? await prisma.departamento.count({ where })
        : tabela === 'perfil'
          ? await prisma.perfil.count({ where })
          : await prisma.fluxo.count({ where });
  if (total !== unicos.length) throw new ErroHttp(400, `Há ${tabela} que não pertence a esta empresa.`);
}
