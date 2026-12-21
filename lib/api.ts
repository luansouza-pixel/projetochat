import type { NextApiRequest, NextApiResponse } from 'next';
import { Prisma } from '@prisma/client';
import { carregarContexto, ipDaRequisicao, type Contexto } from './auth';
import { prisma } from './prisma';
import type { Permissao } from './permissoes';

// ---------------------------------------------------------------------
// Erros e helpers de rota
// ---------------------------------------------------------------------

export class ErroHttp extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

type Executor = (req: NextApiRequest, ctx: Contexto, res: NextApiResponse) => Promise<unknown>;

type DefinicaoMetodo = {
  /** Usuário precisa ter pelo menos UMA destas permissões */
  permissao?: Permissao | Permissao[];
  executar: Executor;
};

/**
 * Cria uma rota de API autenticada.
 * Retorne o objeto a ser enviado como JSON; para outro status use res.status(x) antes de retornar.
 */
export function rota(metodos: Partial<Record<Metodo, DefinicaoMetodo>>) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    const definicao = metodos[req.method as Metodo];
    if (!definicao) {
      res.setHeader('Allow', Object.keys(metodos));
      return res.status(405).json({ erro: `Método ${req.method} não permitido` });
    }

    try {
      const ctx = await carregarContexto(req);
      if (!ctx) throw new ErroHttp(401, 'Sessão expirada. Faça login novamente.');
      if (definicao.permissao) exigir(ctx, definicao.permissao);

      const resultado = await definicao.executar(req, ctx, res);
      if (!res.headersSent) res.json(resultado ?? { ok: true });
    } catch (erro) {
      responderErro(res, erro);
    }
  };
}

/** ErroErp e as subclasses (lib/erp/tipos): sem importar lib/erp aqui */
const ERROS_ERP = new Set(['ErroErp', 'ErroSemPermissao', 'ErroConexaoErp']);

export function responderErro(res: NextApiResponse, erro: unknown) {
  if (res.headersSent) return;
  if (erro instanceof ErroHttp) return res.status(erro.status).json({ erro: erro.message });
  // Falha da integração com o ERP (lib/erp): a mensagem já explica o que conferir
  if (erro instanceof Error && ERROS_ERP.has(erro.name)) return res.status(400).json({ erro: erro.message });
  if (erro instanceof Prisma.PrismaClientKnownRequestError) {
    if (erro.code === 'P2002') return res.status(409).json({ erro: 'Já existe um registro com esses dados.' });
    if (erro.code === 'P2025') return res.status(404).json({ erro: 'Registro não encontrado.' });
  }
  console.error(erro);
  return res.status(500).json({ erro: 'Erro interno no servidor.' });
}

export function exigir(ctx: Contexto, permissao: Permissao | Permissao[]) {
  const lista = Array.isArray(permissao) ? permissao : [permissao];
  if (!lista.some((p) => ctx.permissoes.has(p))) {
    throw new ErroHttp(403, 'Você não tem permissão para esta ação.');
  }
}

export function pode(ctx: Contexto, permissao: Permissao) {
  return ctx.permissoes.has(permissao);
}

/** Empresa em uso na sessão. O super admin precisa ter selecionado uma. */
export function empresaDa(ctx: Contexto): number {
  if (!ctx.empresaId) throw new ErroHttp(400, 'Selecione uma empresa para continuar.');
  return ctx.empresaId;
}

export function exigirSuperAdmin(ctx: Contexto) {
  if (!ctx.usuario.superAdmin) throw new ErroHttp(403, 'Apenas o administrador da plataforma pode fazer isso.');
}

/** Filtro Prisma para registros com filialId, respeitando as filiais do usuário */
export function filtroFiliais(ctx: Contexto) {
  if (ctx.filiais === null) return {};
  return { OR: [{ filialId: { in: ctx.filiais } }, { filialId: null }] };
}

export function podeVerFilial(ctx: Contexto, filialId: number | null | undefined) {
  return ctx.filiais === null || filialId == null || ctx.filiais.includes(filialId);
}

// ---------------------------------------------------------------------
// Leitura de parâmetros
// ---------------------------------------------------------------------

export function idDaRota(req: NextApiRequest, nome = 'id'): number {
  const valor = Number(req.query[nome]);
  if (!Number.isInteger(valor) || valor <= 0) throw new ErroHttp(400, 'Identificador inválido.');
  return valor;
}

type OpcoesTexto = { obrigatorio?: boolean; max?: number; nome?: string };

export function texto(valor: unknown, opcoes: OpcoesTexto & { obrigatorio: true }): string;
export function texto(valor: unknown, opcoes?: OpcoesTexto): string | undefined;
export function texto(valor: unknown, { obrigatorio = false, max = 500, nome = 'Campo' }: OpcoesTexto = {}) {
  if (valor === undefined || valor === null || (typeof valor === 'string' && valor.trim() === '')) {
    if (obrigatorio) throw new ErroHttp(400, `${nome} é obrigatório.`);
    return undefined;
  }
  if (typeof valor !== 'string') throw new ErroHttp(400, `${nome} inválido.`);
  const limpo = valor.trim();
  if (limpo.length > max) throw new ErroHttp(400, `${nome} deve ter no máximo ${max} caracteres.`);
  return limpo;
}

export function inteiroOpcional(valor: unknown, nome = 'Campo'): number | null | undefined {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) throw new ErroHttp(400, `${nome} inválido.`);
  return n;
}

export function listaInteiros(valor: unknown, nome = 'Lista'): number[] | undefined {
  if (valor === undefined) return undefined;
  if (!Array.isArray(valor)) throw new ErroHttp(400, `${nome} inválida.`);
  return valor.map((v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new ErroHttp(400, `${nome} inválida.`);
    return n;
  });
}

export function somenteDigitos(valor: string) {
  return valor.replace(/\D/g, '');
}

// ---------------------------------------------------------------------
// Auditoria
// ---------------------------------------------------------------------

export function auditar(
  req: NextApiRequest,
  ctx: Contexto,
  acao: string,
  entidade: string,
  entidadeId?: string | number,
  dados?: Prisma.InputJsonValue,
) {
  prisma.auditoria
    .create({
      data: {
        empresaId: ctx.empresaId,
        usuarioId: ctx.usuario.id,
        acao,
        entidade,
        entidadeId: entidadeId === undefined ? null : String(entidadeId),
        dados,
        ip: ipDaRequisicao(req),
      },
    })
    .catch((erro) => console.error('Falha ao registrar auditoria', erro));
}
