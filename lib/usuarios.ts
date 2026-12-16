import type { NextApiRequest } from 'next';
import { Prisma } from '@prisma/client';
import type { Contexto } from './auth';
import { ErroHttp, inteiroOpcional, listaInteiros, texto } from './api';
import { booleano, garantirDaEmpresa } from './dados';
import { exigirSubconjunto } from './escalonamento';
import { permissoesDoPerfil } from './permissoes';
import { prisma } from './prisma';
import { validarForcaSenha } from './senha';

export const camposUsuario = {
  id: true,
  nome: true,
  email: true,
  ativo: true,
  todasFiliais: true,
  codVendSankhya: true,
  ultimoAcesso: true,
  criadoEm: true,
  perfil: { select: { id: true, nome: true } },
  filiais: { select: { filialId: true } },
  departamentos: { select: { departamentoId: true } },
} satisfies Prisma.UsuarioSelect;

type UsuarioBanco = Prisma.UsuarioGetPayload<{ select: typeof camposUsuario }>;

export function usuarioPublico(u: UsuarioBanco) {
  return {
    ...u,
    filiais: u.filiais.map((f) => f.filialId),
    departamentos: u.departamentos.map((d) => d.departamentoId),
  };
}

/** Lê e valida o corpo de criação/edição de usuário */
export async function lerUsuario(req: NextApiRequest, ctx: Contexto, empresaId: number, criando: boolean) {
  const b = req.body || {};
  const email = texto(b.email, { obrigatorio: criando, max: 150, nome: 'E-mail' })?.toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroHttp(400, 'E-mail inválido.');

  const senha = texto(b.senha, { obrigatorio: criando, max: 200, nome: 'Senha' });
  if (senha) {
    const problema = validarForcaSenha(senha);
    if (problema) throw new ErroHttp(400, problema);
  }

  const perfilId = inteiroOpcional(b.perfilId, 'Perfil');
  if (criando && !perfilId) throw new ErroHttp(400, 'Escolha um perfil.');
  if (perfilId) {
    const perfil = await prisma.perfil.findFirst({ where: { id: perfilId, empresaId } });
    if (!perfil) throw new ErroHttp(400, 'Perfil não pertence a esta empresa.');
    exigirSubconjunto(ctx, permissoesDoPerfil(perfil));
  }

  const filiais = listaInteiros(b.filiais, 'Filiais');
  const departamentos = listaInteiros(b.departamentos, 'Departamentos');
  await garantirDaEmpresa('filial', empresaId, filiais || []);
  await garantirDaEmpresa('departamento', empresaId, departamentos || []);

  const todasFiliais = booleano(b.todasFiliais);
  if (todasFiliais === false && filiais && filiais.length === 0) {
    throw new ErroHttp(400, 'Selecione ao menos uma filial ou marque "todas as filiais".');
  }

  return {
    nome: texto(b.nome, { obrigatorio: criando, max: 120, nome: 'Nome' }),
    email,
    senha,
    perfilId,
    todasFiliais,
    /** CODVEND no Sankhya; null apaga, ausente mantém */
    codVendSankhya: inteiroOpcional(b.codVendSankhya, 'Código de vendedor no Sankhya'),
    ativo: booleano(b.ativo),
    filiais,
    departamentos,
  };
}
