// Utilitários dos testes que usam o banco (*.banco.test.ts). Nunca importar em código de produção.
import { createHash } from 'crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import { COOKIE_SESSAO } from '../lib/auth';
import { cifrar } from '../lib/cripto';
import { prisma } from '../lib/prisma';
import { chaveTelefone } from '../lib/telefone';

/** Segredo do cabeçalho do webhook do canal criado por criarEmpresaTeste */
export const SEGREDO_WEBHOOK_TESTE = 'segredo-de-teste';

export async function limparBanco() {
  // auditar() grava em segundo plano: a gravação do teste anterior pode disputar o TRUNCATE (deadlock 40P01)
  for (let tentativa = 1; ; tentativa++) {
    try {
      await prisma.$executeRawUnsafe('TRUNCATE "Empresa" RESTART IDENTITY CASCADE');
      return;
    } catch (erro) {
      if (tentativa >= 5 || !String((erro as Error).message).includes('40P01')) throw erro;
      await new Promise((r) => setTimeout(r, 50 * tentativa));
    }
  }
}

export async function criarEmpresaTeste(opcoes: { exigirCodigoAtivacao?: boolean } = {}) {
  const empresa = await prisma.empresa.create({ data: { nome: 'Empresa Teste', cnpj: `${Date.now()}${Math.random()}`.slice(0, 18) } });
  const departamento = await prisma.departamento.create({ data: { empresaId: empresa.id, nome: 'Vendas' } });
  const canal = await prisma.canal.create({
    data: {
      empresaId: empresa.id,
      nome: 'WhatsApp Teste',
      numero: `55119${String(empresa.id).padStart(8, '0')}`,
      provedor: 'DIALOG360',
      webhookToken: `tok-teste-${empresa.id}`,
      credenciais: { apiKey: cifrar('k'), segredoWebhook: cifrar(SEGREDO_WEBHOOK_TESTE) },
    },
  });
  await prisma.configBot.create({
    data: {
      empresaId: empresa.id,
      departamentoPadraoId: departamento.id,
      exigirCodigoAtivacao: opcoes.exigirCodigoAtivacao ?? true,
    },
  });
  return { empresaId: empresa.id, canalId: canal.id, departamentoId: departamento.id };
}

/** Cadastra o número como autorizado: já ativado (padrão), aguardando o código ou desativado. */
export function autorizarNumero(empresaId: number, telefone: string, situacao: 'ativado' | 'aguardando' | 'desativado' = 'ativado') {
  return prisma.numeroAutorizado.create({
    data: {
      empresaId,
      telefone,
      telefoneChave: chaveTelefone(telefone),
      nome: 'Instalador Teste',
      ativo: situacao !== 'desativado',
      ativadoEm: situacao === 'aguardando' ? null : new Date(),
    },
  });
}

/** Administrador com sessão válida, como depois do login. Devolve o token do cookie. */
export async function sessaoAdmin(empresaId: number) {
  const usuario = await prisma.usuario.create({
    data: { empresaId, nome: 'Admin Teste', email: `admin-${empresaId}-${Date.now()}-${Math.random()}@teste.local`, senhaHash: 'x', superAdmin: true },
  });
  const token = `sessao-${usuario.id}-${Math.random()}`;
  await prisma.sessao.create({
    data: { id: createHash('sha256').update(token).digest('hex'), usuarioId: usuario.id, empresaId, expiraEm: new Date(Date.now() + 3600000) },
  });
  return { token, usuarioId: usuario.id };
}

/** Usuário comum com estas permissões; filiais = null → todas */
export async function sessaoCom(empresaId: number, permissoes: string[], filiais: number[] | null = null) {
  const perfil = await prisma.perfil.create({ data: { empresaId, nome: `p-${Math.random()}`, permissoes } });
  const usuario = await prisma.usuario.create({
    data: {
      empresaId,
      perfilId: perfil.id,
      nome: 'Vendedor',
      email: `u-${Math.random()}@teste.local`,
      senhaHash: 'x',
      todasFiliais: filiais === null,
      filiais: { create: (filiais ?? []).map((filialId) => ({ filialId })) },
    },
  });
  const token = `sessao-${usuario.id}-${Math.random()}`;
  await prisma.sessao.create({ data: { id: createHash('sha256').update(token).digest('hex'), usuarioId: usuario.id, empresaId, expiraEm: new Date(Date.now() + 3600000) } });
  return token;
}


type Rota = (req: NextApiRequest, res: NextApiResponse) => unknown;

/** Chama uma rota de API como o Next faria, com req/res de mentira. Cabeçalhos em minúsculas, como no Node. */
export async function chamarRota(
  handler: Rota,
  opcoes: { metodo: string; query?: Record<string, string>; corpo?: unknown; token?: string; headers?: Record<string, string> },
) {
  const resultado: { status: number; corpo?: unknown } = { status: 200 };
  let enviado = false;
  const res = {
    get headersSent() {
      return enviado;
    },
    status(codigo: number) {
      resultado.status = codigo;
      return res;
    },
    json(dados: unknown) {
      resultado.corpo = dados;
      enviado = true;
      return res;
    },
    setHeader() {
      return res;
    },
    end() {
      enviado = true;
      return res;
    },
  } as unknown as NextApiResponse;
  const req = {
    method: opcoes.metodo,
    query: opcoes.query ?? {},
    body: opcoes.corpo,
    cookies: opcoes.token ? { [COOKIE_SESSAO]: opcoes.token } : {},
    headers: opcoes.headers ?? {},
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as NextApiRequest;
  await handler(req, res);
  return resultado;
}
