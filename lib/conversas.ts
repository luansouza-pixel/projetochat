import { randomBytes } from 'crypto';
import { Prisma, StatusConversa } from '@prisma/client';
import type { Contexto } from './auth';
import { empresaDa, ErroHttp, filtroFiliais, pode } from './api';
import { prisma } from './prisma';
import { chaveTelefone } from './telefone';

/**
 * Regras de visibilidade das conversas:
 * - sempre dentro da empresa e das filiais do usuário;
 * - com "atendimento.todas" vê tudo;
 * - sem ela vê a fila (dos seus departamentos, ou sem departamento) e as que estão com ele.
 */
export async function whereVisivel(ctx: Contexto): Promise<Prisma.ConversaWhereInput> {
  const base: Prisma.ConversaWhereInput = { empresaId: empresaDa(ctx), ...filtroFiliais(ctx) };
  if (pode(ctx, 'atendimento.todas')) return base;

  const meusDepartamentos = await prisma.usuarioDepartamento.findMany({
    where: { usuarioId: ctx.usuario.id },
    select: { departamentoId: true },
  });
  const filtroFila: Prisma.ConversaWhereInput = meusDepartamentos.length
    ? { status: 'FILA', OR: [{ departamentoId: null }, { departamentoId: { in: meusDepartamentos.map((d) => d.departamentoId) } }] }
    : { status: 'FILA' };

  return { AND: [base, { OR: [filtroFila, { operadorId: ctx.usuario.id }] }] };
}

export async function carregarConversa(ctx: Contexto, id: number) {
  const conversa = await prisma.conversa.findFirst({ where: { AND: [{ id }, await whereVisivel(ctx)] } });
  if (!conversa) throw new ErroHttp(404, 'Conversa não encontrada.');
  return conversa;
}

/** Contato da conversa e o cadastro dele em Números autorizados (null = sem cadastro) */
export async function numeroDaConversa(conversa: { empresaId: number; contatoId: number }) {
  const contato = await prisma.contato.findUniqueOrThrow({ where: { id: conversa.contatoId }, select: { telefone: true } });
  const numero = await prisma.numeroAutorizado.findUnique({
    where: { empresaId_telefoneChave: { empresaId: conversa.empresaId, telefoneChave: chaveTelefone(contato.telefone) } },
    select: { id: true, codParc: true, filial: { select: { uf: true } } },
  });
  return { contato, numero };
}

/** Quem pode mexer na conversa: o operador dono ou quem tem atendimento.transferir */
export function exigirDonoOuGestor(ctx: Contexto, conversa: { operadorId: number | null }) {
  if (conversa.operadorId !== ctx.usuario.id && !pode(ctx, 'atendimento.transferir')) {
    throw new ErroHttp(403, 'Esta conversa está com outro operador.');
  }
}

export function lerStatus(valor: unknown): StatusConversa | undefined {
  if (typeof valor !== 'string' || !valor) return undefined;
  if (!(valor in StatusConversa)) throw new ErroHttp(400, 'Status inválido.');
  return valor as StatusConversa;
}

export function gerarProtocolo() {
  const d = new Date();
  const data = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${data}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export async function registrarEventoSistema(conversaId: number, texto: string) {
  await prisma.mensagem.create({
    data: { conversaId, direcao: 'SAIDA', origem: 'SISTEMA', texto, interna: true, status: 'ENVIADA' },
  });
}

export const camposListaConversa = {
  id: true,
  protocolo: true,
  status: true,
  naoLidas: true,
  ultimaMensagem: true,
  ultimaMensagemEm: true,
  abertaEm: true,
  contato: { select: { id: true, nome: true, telefone: true, tags: true, empresaContato: true } },
  operador: { select: { id: true, nome: true } },
  departamento: { select: { id: true, nome: true } },
  filial: { select: { id: true, nome: true } },
  canal: { select: { id: true, nome: true, numero: true } },
  // Orçamento em montagem, gravando ou com erro
  _count: { select: { orcamentos: { where: { status: { in: ['RASCUNHO', 'ENVIANDO', 'ERRO'] } } } } },
} satisfies Prisma.ConversaSelect;

/** Formato da tela: a contagem vira só a marca "Aguardando orçamento" */
export function conversaParaTela<T extends { _count: { orcamentos: number } }>({ _count, ...c }: T) {
  return { ...c, aguardandoOrcamento: _count.orcamentos > 0 };
}
