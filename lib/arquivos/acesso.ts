import type { Arquivo } from '@prisma/client';
import { empresaDa, ErroHttp, pode } from '../api';
import type { Contexto } from '../auth';
import { whereVisivel } from '../conversas';
import { prisma } from '../prisma';
import { salvarArquivo } from './armazenamento';
import { detectarTipo } from './tipo';
import { converterParaVoz } from './voz';
import { whereOrcamentosVisiveis } from '../orcamento/api';

// Quem pode subir e abrir arquivos do chat.

export const LIMITE_UPLOAD = 16 * 1024 * 1024;

export type ArquivoResumo = { id: number; nome: string; mime: string; tamanho: number };

export const resumoArquivo = (a: Arquivo | ArquivoResumo): ArquivoResumo => ({ id: a.id, nome: a.nome, mime: a.mime, tamanho: a.tamanho });

/** Valida e guarda um arquivo enviado pelo operador. `voz` = áudio gravado no navegador, convertido para ogg/opus. */
export async function registrarUpload(ctx: Contexto, d: { dados: Buffer; nome: string; voz: boolean }): Promise<ArquivoResumo> {
  const empresaId = empresaDa(ctx);
  if (!d.dados.length) throw new ErroHttp(400, 'Arquivo vazio.');
  if (d.dados.length > LIMITE_UPLOAD) throw new ErroHttp(413, 'Arquivo maior que 16 MB.');
  const tipo = detectarTipo(d.dados, d.nome);
  if (!tipo) throw new ErroHttp(400, 'Tipo de arquivo não permitido.');

  let dados = d.dados;
  let nome = d.nome;
  let mime = tipo.mime;
  if (d.voz) {
    if (mime !== 'audio/webm' && mime !== 'audio/ogg') throw new ErroHttp(400, 'Áudio gravado inválido.');
    try {
      dados = await converterParaVoz(d.dados);
    } catch (erro) {
      throw new ErroHttp(400, (erro as Error).message);
    }
    nome = 'voz.ogg';
    mime = 'audio/ogg';
  }

  const arquivo = await salvarArquivo({ empresaId, dados, nome, mime, enviadoPorId: ctx.usuario.id });
  return resumoArquivo(arquivo);
}

/** Arquivo que o usuário pode abrir; 404 em qualquer outro caso (sem revelar se existe). */
export async function arquivoVisivel(ctx: Contexto, id: number): Promise<Arquivo> {
  const naoEncontrado = new ErroHttp(404, 'Arquivo não encontrado.');
  const arquivo = await prisma.arquivo.findFirst({
    where: { id, empresaId: empresaDa(ctx) },
    include: {
      mensagens: { select: { conversaId: true }, take: 1 },
      mensagensInternas: { select: { remetenteId: true, destinatarioId: true }, take: 1 },
      orcamentos: { select: { id: true }, take: 1 },
      logosDe: { select: { id: true }, take: 1 },
    },
  });
  if (!arquivo) throw naoEncontrado;
  const { mensagens, mensagensInternas, orcamentos, logosDe, ...dados } = arquivo;
  const eu = ctx.usuario.id;

  // Logo de instalador: quem cuida do cadastro ou faz orçamento
  if (logosDe.length && (pode(ctx, 'acesso.autorizados') || pode(ctx, 'orcamentos.ver'))) return dados;

  // PDF de orçamento: quem vê aquele orçamento (empresa e filiais do usuário) abre; quem vê a conversa onde ele foi enviado também, abaixo
  if (orcamentos.length && pode(ctx, 'orcamentos.ver')) {
    const visivel = await prisma.orcamento.findFirst({ where: { AND: [{ arquivoId: id }, whereOrcamentosVisiveis(ctx)] }, select: { id: true } });
    if (visivel) return dados;
  }

  if (mensagens.length) {
    // Arquivo de conversa com cliente: só para quem pode ver atendimentos (não basta o chat interno)
    if (!pode(ctx, 'atendimento.ver')) throw naoEncontrado;
    const visivel = await prisma.conversa.findFirst({
      where: { AND: [{ id: mensagens[0].conversaId }, await whereVisivel(ctx)] },
      select: { id: true },
    });
    if (visivel) return dados;
    throw naoEncontrado;
  }
  if (mensagensInternas.length) {
    const m = mensagensInternas[0];
    if (m.remetenteId === eu || m.destinatarioId === eu) return dados;
    throw naoEncontrado;
  }
  if (arquivo.enviadoPorId === eu) return dados;
  throw naoEncontrado;
}
