import { createHash, randomBytes } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma } from './prisma';
import { TODAS_PERMISSOES, permissoesDoPerfil, type Permissao } from './permissoes';

export const COOKIE_SESSAO = 'omni_sessao';
const HORAS_SESSAO = Number(process.env.SESSAO_HORAS || 12);

export type Contexto = {
  sessaoId: string;
  usuario: {
    id: number;
    nome: string;
    email: string;
    superAdmin: boolean;
    empresaId: number | null;
  };
  /** Empresa em uso. Para o super admin pode ser null (nenhuma selecionada). */
  empresaId: number | null;
  perfil: string | null;
  permissoes: Set<Permissao>;
  /** null = acesso a todas as filiais da empresa */
  filiais: number[] | null;
};

type Req = IncomingMessage & { cookies?: Partial<Record<string, string>> };

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function cookieSeguro() {
  if (process.env.COOKIE_SEGURO) return process.env.COOKIE_SEGURO === 'true';
  return process.env.NODE_ENV === 'production';
}

function montarCookie(valor: string, maxAgeSeg: number) {
  const partes = [
    `${COOKIE_SESSAO}=${valor}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeg}`,
  ];
  if (cookieSeguro()) partes.push('Secure');
  return partes.join('; ');
}

export function ipDaRequisicao(req: IncomingMessage) {
  const encaminhado = req.headers['x-forwarded-for'];
  const ip = Array.isArray(encaminhado) ? encaminhado[0] : encaminhado?.split(',')[0];
  return (ip || req.socket.remoteAddress || '').trim() || null;
}

export async function criarSessao(req: Req, res: ServerResponse, usuario: { id: number; empresaId: number | null }) {
  const token = randomBytes(32).toString('base64url');
  const expiraEm = new Date(Date.now() + HORAS_SESSAO * 3600 * 1000);
  await prisma.sessao.create({
    data: {
      id: hashToken(token),
      usuarioId: usuario.id,
      empresaId: usuario.empresaId,
      expiraEm,
      ip: ipDaRequisicao(req),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
    },
  });
  res.setHeader('Set-Cookie', montarCookie(token, HORAS_SESSAO * 3600));
}

export async function encerrarSessao(req: Req, res: ServerResponse) {
  const token = req.cookies?.[COOKIE_SESSAO];
  if (token) await prisma.sessao.deleteMany({ where: { id: hashToken(token) } });
  res.setHeader('Set-Cookie', montarCookie('', 0));
}

export async function carregarContexto(req: Req): Promise<Contexto | null> {
  const token = req.cookies?.[COOKIE_SESSAO];
  if (!token) return null;

  const sessao = await prisma.sessao.findUnique({
    where: { id: hashToken(token) },
    include: {
      usuario: {
        include: {
          perfil: true,
          filiais: { select: { filialId: true } },
          empresa: { select: { ativa: true } },
        },
      },
    },
  });

  if (!sessao) return null;
  const { usuario } = sessao;
  const empresaInativa = usuario.empresa && !usuario.empresa.ativa;
  if (sessao.expiraEm < new Date() || !usuario.ativo || (empresaInativa && !usuario.superAdmin)) {
    await prisma.sessao.delete({ where: { id: sessao.id } }).catch(() => undefined);
    return null;
  }

  const permissoes = new Set<Permissao>(usuario.superAdmin ? TODAS_PERMISSOES : permissoesDoPerfil(usuario.perfil));

  return {
    sessaoId: sessao.id,
    usuario: {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      superAdmin: usuario.superAdmin,
      empresaId: usuario.empresaId,
    },
    empresaId: usuario.superAdmin ? sessao.empresaId : usuario.empresaId,
    perfil: usuario.superAdmin ? 'Super Admin' : usuario.perfil?.nome || null,
    permissoes,
    filiais: usuario.superAdmin || usuario.todasFiliais ? null : usuario.filiais.map((f) => f.filialId),
  };
}
