import type { Orcamento } from '@prisma/client';
import { empresaDa, ErroHttp, pode } from '../api';
import type { Contexto } from '../auth';
import { exigirDonoOuGestor, whereVisivel } from '../conversas';
import { prisma } from '../prisma';
import { chaveTelefone } from '../telefone';
import { enfileirar, motivoParaNaoEnviar } from '../whatsapp/fila';
import { gerarPdfDoOrcamento } from './gerarPdf';
import { numeroOrcamento, situacaoDoOrcamento, STATUS_PRONTOS } from './situacao';

// Envio do PDF de um orçamento pelo WhatsApp, a partir da tela Orçamentos ou da conversa.

/** Contatos com cadastro ativo e conversa que o usuário vê; quem é o dono do orçamento vem primeiro */
export async function contatosParaEnvio(ctx: Contexto, o: Pick<Orcamento, 'numeroAutorizadoId'>, busca = '') {
  const empresaId = empresaDa(ctx);
  const numeros = await prisma.numeroAutorizado.findMany({ where: { empresaId, ativo: true }, select: { id: true, nome: true, telefoneChave: true } });
  const porChave = new Map(numeros.map((n) => [n.telefoneChave, n]));
  const contatos = await prisma.contato.findMany({
    where: { empresaId, conversas: { some: await whereVisivel(ctx) } },
    select: { id: true, nome: true, telefone: true },
    orderBy: { nome: 'asc' },
  });
  const termo = busca.trim().toLowerCase();
  const digitos = termo.replace(/\D/g, '');
  return contatos
    .flatMap((c) => {
      const n = porChave.get(chaveTelefone(c.telefone));
      if (!n || (termo && !c.nome.toLowerCase().includes(termo) && !(digitos && c.telefone.includes(digitos)))) return [];
      return [{ contatoId: c.id, nome: c.nome, telefone: c.telefone, doOrcamento: n.id === o.numeroAutorizadoId }];
    })
    .sort((a, b) => Number(b.doOrcamento) - Number(a.doOrcamento))
    .slice(0, 50);
}

type ConversaDestino = { id: number; empresaId: number; contatoId: number; canalId: number | null; contato: { telefone: string } };

/** Põe o PDF na fila da conversa. Quem chama já conferiu se o usuário pode mexer nela. */
export async function enviarOrcamento(ctx: Contexto, o: Orcamento, conversa: ConversaDestino) {
  if (!pode(ctx, 'atendimento.responder')) throw new ErroHttp(403, 'Você não tem permissão para enviar mensagens.');
  if (!STATUS_PRONTOS.includes(o.status)) throw new ErroHttp(400, 'Este orçamento ainda não foi concluído.');
  if (situacaoDoOrcamento(o) === 'CANCELADO') throw new ErroHttp(400, 'Orçamento cancelado não é enviado.');
  const motivo = await motivoParaNaoEnviar(conversa, new Date());
  if (motivo) throw new ErroHttp(400, motivo);
  const arquivoId = o.arquivoId ?? (await gerarPdfDoOrcamento(o.id).catch(() => null));
  if (!arquivoId) throw new ErroHttp(400, 'Não foi possível gerar o PDF. Tente de novo.');
  await enfileirar({
    conversaId: conversa.id,
    origem: 'OPERADOR',
    autorId: ctx.usuario.id,
    conteudo: { tipo: 'midia', midia: 'documento', arquivoId, legenda: `Orçamento nº ${numeroOrcamento(o)}` },
  });
}

/** Envia na conversa mais recente do contato (dentro do que o usuário vê) */
export async function enviarAoContato(ctx: Contexto, o: Orcamento, contatoId: number) {
  const permitido = (await cadastroDoContato(ctx, contatoId)) !== null;
  const conversa =
    permitido &&
    (await prisma.conversa.findFirst({
      where: { AND: [{ contatoId }, await whereVisivel(ctx)] },
      orderBy: { id: 'desc' },
      include: { contato: { select: { telefone: true } } },
    }));
  if (!conversa) throw new ErroHttp(404, 'Contato não encontrado ou sem conversa.');
  if (conversa.status === 'ATIVO') exigirDonoOuGestor(ctx, conversa);
  await enviarOrcamento(ctx, o, conversa);
  return conversa.id;
}

/** Contato da empresa com cadastro ativo em Números autorizados */
async function cadastroDoContato(ctx: Contexto, contatoId: number) {
  const empresaId = empresaDa(ctx);
  const contato = await prisma.contato.findFirst({ where: { id: contatoId, empresaId }, select: { telefone: true } });
  if (!contato) return null;
  return prisma.numeroAutorizado.findFirst({ where: { empresaId, ativo: true, telefoneChave: chaveTelefone(contato.telefone) }, select: { id: true } });
}
