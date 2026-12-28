import type { Canal, Prisma } from '@prisma/client';
import { TEXTOS_ACESSO } from '../acesso/textos';
import { interpretarMensagem } from '../assistente/interpretar';
import { permitirMensagem } from '../assistente/limite';
import { registrarEventoSistema } from '../conversas';
import { situacaoParceiro } from '../erp/parceiro';
import { prisma } from '../prisma';
import { enfileirar } from '../whatsapp/fila';
import { consultarErp } from '../erp/consultar';
import { tabelaDoEstado } from '../erp/mapear';
import { montarResultadoConsulta } from './consulta';
import { conduzirOrcamento, TEXTOS_ORCAMENTO, type SaidaOrcamento } from '../orcamento/conversa';
import { avancar, continuarAposConsulta, continuarAposInterpretacao, continuarAposOrcamento, TEXTO_CONSULTA_INDISPONIVEL, type ContextoFluxo, type ResultadoConsultaFluxo, type ResultadoFluxo } from './motor';
import type { Definicao, DestinoTransferencia, EstadoFluxo, PassoMeusOrcamentos, PassoOrcamento } from './tipos';

// Fluxo do bot nas conversas do WhatsApp (spec §6.3). Roda só enquanto a conversa está no BOT,
// para contatos já liberados; as respostas saem pela fila de envio, na ordem.

export const TEXTO_MUITAS_MENSAGENS = 'Recebi muitas mensagens seguidas. Espere um minuto e escreva de novo.';

/** Fluxo que roda no canal: ligado e publicado. null = conversas vão direto para a fila. */
export async function fluxoDoCanal(canal: Pick<Canal, 'empresaId' | 'fluxoId'>) {
  if (!canal.fluxoId) return null;
  const fluxo = await prisma.fluxo.findFirst({
    where: { id: canal.fluxoId, empresaId: canal.empresaId, ativo: true, publicadoEm: { not: null } },
    select: { id: true, versao: true, definicao: true },
  });
  const definicao = fluxo?.definicao as Definicao | undefined;
  if (!fluxo || !definicao || typeof definicao.inicio !== 'string' || !Array.isArray(definicao.passos)) return null;
  return { id: fluxo.id, versao: fluxo.versao, definicao };
}

/** Estado gravado na conversa; formato desconhecido (anterior ao editor) faz o fluxo recomeçar */
function lerEstado(valor: Prisma.JsonValue | null): EstadoFluxo | null {
  const e = valor as Partial<EstadoFluxo> | null;
  if (!e || typeof e !== 'object' || typeof e.fluxoId !== 'number' || typeof e.versao !== 'number') return null;
  if (typeof e.atualizadoEm !== 'string' || typeof e.erros !== 'number' || !e.variaveis || typeof e.variaveis !== 'object') return null;
  if (e.passo !== null && typeof e.passo !== 'string') return null;
  return e as EstadoFluxo;
}

export function notaTransferencia(variaveis: Record<string, string>): string {
  const respostas = Object.entries(variaveis).map(([chave, valor]) => `${chave}: ${valor}`);
  return respostas.length ? `Transferido pelo fluxo. Respostas: ${respostas.join('; ')}` : 'Transferido pelo fluxo.';
}

/**
 * Passa a mensagem pelo fluxo do canal. Devolve false quando o canal não tem fluxo ligado e publicado
 * (quem chamou segue como antes: direto para a fila).
 */
export async function executarFluxo(p: {
  conversaId: number;
  canal: Canal;
  /** codParc: parceiro no Sankhya; inativo/bloqueado lá → nada do ERP sai para ele. assistente: IA ligada para o número */
  autorizado: { id?: number; nome: string; vendedorId: number | null; codParc?: number | null; testador?: boolean; assistente?: boolean; filialId?: number | null };
  texto?: string;
  agora: Date;
  departamentoPadraoId: number | null;
}): Promise<boolean> {
  const fluxo = await fluxoDoCanal(p.canal);
  if (!fluxo) return false;

  const conversa = await prisma.conversa.findUnique({ where: { id: p.conversaId }, select: { status: true, fluxoEstado: true } });
  // Já com a equipe (fila/atendimento): o fluxo não fala mais nada nesta conversa
  if (!conversa || conversa.status !== 'BOT') return true;

  // Vendedor do cadastro, se ainda estiver ativo na empresa
  const vendedor = p.autorizado.vendedorId
    ? await prisma.usuario.findFirst({ where: { id: p.autorizado.vendedorId, empresaId: p.canal.empresaId, ativo: true }, select: { id: true, nome: true } })
    : null;

  // O preço mostrado é o da tabela do estado da filial do cliente
  const filial = p.autorizado.filialId ? await prisma.filial.findFirst({ where: { id: p.autorizado.filialId, empresaId: p.canal.empresaId }, select: { uf: true } }) : null;
  const uf = filial?.uf ?? null;

  const ctx: ContextoFluxo = { fluxoId: fluxo.id, versao: fluxo.versao, agora: p.agora, nome: p.autorizado.nome, vendedor: vendedor?.nome ?? null, assistente: p.autorizado.assistente ?? false };
  const anterior = lerEstado(conversa.fluxoEstado);
  let inicial = avancar(fluxo.definicao, anterior, { texto: p.texto }, ctx);

  // Antes de qualquer dado do ERP: parceiro inativo/bloqueado no Sankhya é tratado como não autorizado
  let parceiro: Awaited<ReturnType<typeof situacaoParceiro>> = 'sem_verificacao';
  // Escolha na lista/detalhe da consulta também mostra dado do ERP (guardado no estado)
  const escolhaDaConsulta = Boolean(anterior?.consulta) && !inicial.acao;
  if ((inicial.acao?.tipo === 'consultar' || inicial.acao?.tipo === 'orcamento' || inicial.acao?.tipo === 'interpretar' || escolhaDaConsulta) && p.autorizado.codParc) {
    parceiro = await situacaoParceiro(p.canal.empresaId, p.autorizado.codParc);
    if (parceiro === 'inativo') {
      await bloquearParceiroInativo(p.conversaId, { ...inicial.estado, passo: null }, p.departamentoPadraoId);
      return true;
    }
    // Sem saber se o parceiro está ativo, nada do ERP sai: avisa e passa para a equipe
    if (parceiro === 'desconhecido' && inicial.acao?.tipo !== 'consultar') {
      const texto = inicial.acao?.tipo === 'orcamento' ? TEXTOS_ORCAMENTO.parceiroIndisponivel : TEXTO_CONSULTA_INDISPONIVEL;
      await semParceiroConferido(p.conversaId, { ...inicial.estado, passo: null }, texto, p.departamentoPadraoId);
      return true;
    }
  }
  // Assistente: a IA só diz o que o cliente quer; daqui em diante é o fluxo de sempre
  if (inicial.acao?.tipo === 'interpretar') {
    const permissao = permitirMensagem(p.autorizado.id ?? -p.conversaId, p.agora.getTime());
    if (permissao !== 'sim') {
      if (permissao === 'avisar' && (await aindaNoBot(p.conversaId))) await enfileirar({ conversaId: p.conversaId, origem: 'BOT', conteudo: { tipo: 'texto', texto: TEXTO_MUITAS_MENSAGENS } });
      return true;
    }
    const intencao = await interpretarMensagem(inicial.acao.falas, { chave: process.env.GEMINI_API_KEY || undefined, modelo: process.env.GEMINI_MODELO || undefined });
    inicial = continuarAposInterpretacao(fluxo.definicao, inicial.estado, intencao, ctx);
  }
  let r = await comConsulta(fluxo.definicao, inicial, ctx, p.canal.empresaId, uf, parceiro === 'desconhecido');
  let envios: SaidaOrcamento[] = [...r.saidas];
  /** Resultado de uma gravação no Sankhya: sai mesmo que a equipe tenha assumido */
  const daGravacao: SaidaOrcamento[] = [];

  // A equipe pode ter assumido enquanto a IA ou o ERP respondia: o bot não fala por cima
  if (r.acao?.tipo === 'orcamento' && !(await aindaNoBot(p.conversaId))) return true;

  // Passos de orçamento: conduzidos fora do motor; ao terminar, o fluxo segue (pode cair em outro passo de orçamento)
  for (let voltas = 0; r.acao?.tipo === 'orcamento' && voltas < 5; voltas++) {
    const acao = r.acao;
    const passo = fluxo.definicao.passos.find((x) => x.id === acao.passo) as PassoOrcamento | PassoMeusOrcamentos | undefined;
    if (!passo || !p.autorizado.id) {
      r = continuarAposOrcamento(fluxo.definicao, r.estado, { transferir: 'Passo de orçamento sem número cadastrado.' }, ctx);
      break;
    }
    const o = await conduzirOrcamento({
      conversaId: p.conversaId,
      empresaId: p.canal.empresaId,
      autorizado: { id: p.autorizado.id, nome: p.autorizado.nome, codParc: p.autorizado.codParc ?? null, testador: p.autorizado.testador ?? false, filialId: p.autorizado.filialId ?? null, uf, vendedorId: p.autorizado.vendedorId },
      passo,
      texto: acao.texto,
      variaveis: r.estado.variaveis,
      subestado: r.estado.orcamento,
      agora: p.agora,
    });
    envios.push(...o.saidas);
    if (o.gravacao) daGravacao.push(...o.saidas);
    // O produto escolhido na consulta só vale para a entrada no orçamento
    if (acao.texto === undefined) delete r.estado.variaveis.produtoEscolhido;
    if (!o.fim) {
      r = { estado: { ...r.estado, orcamento: o.subestado }, saidas: [] };
      break;
    }
    r = continuarAposOrcamento(fluxo.definicao, r.estado, o.fim, ctx);
    envios.push(...r.saidas);
  }

  // Estado primeiro: se um envio falhar, a próxima mensagem continua do ponto certo
  const noBot = await gravarEstado(p.conversaId, r.estado);
  if (!noBot) {
    if (!daGravacao.length) return true;
    envios = daGravacao;
    // Falha ao gravar: o aviso para conferir no Sankhya fica na conversa de quem assumiu
    if (r.acao?.tipo === 'transferir' && r.acao.nota) await registrarEventoSistema(p.conversaId, r.acao.nota);
  }
  for (const envio of envios) {
    const conteudo =
      typeof envio === 'string'
        ? ({ tipo: 'texto', texto: envio } as const)
        : ({ tipo: 'midia', midia: 'documento', arquivoId: envio.documentoArquivoId, legenda: envio.legenda } as const);
    await enfileirar({ conversaId: p.conversaId, origem: 'BOT', conteudo });
  }

  if (r.acao?.tipo === 'transferir') {
    const destino = await resolverDestino(r.acao.destino, p.canal.empresaId, vendedor?.id ?? null, p.departamentoPadraoId);
    const { count } = await prisma.conversa.updateMany({ where: { id: p.conversaId, status: 'BOT' }, data: { status: 'FILA', ...destino } });
    if (count) await registrarEventoSistema(p.conversaId, r.acao.nota ?? notaTransferencia(r.estado.variaveis));
  } else if (r.acao?.tipo === 'encerrar') {
    const { count } = await prisma.conversa.updateMany({
      where: { id: p.conversaId, status: 'BOT' },
      data: { status: 'FINALIZADO', finalizadaEm: p.agora },
    });
    if (count) await registrarEventoSistema(p.conversaId, 'Conversa encerrada pelo fluxo.');
  }
  return true;
}

async function aindaNoBot(conversaId: number): Promise<boolean> {
  return (await prisma.conversa.count({ where: { id: conversaId, status: 'BOT' } })) > 0;
}

/** Grava o estado só enquanto a conversa está com o bot; false = a equipe assumiu (ou foi encerrada) */
async function gravarEstado(conversaId: number, estado: EstadoFluxo): Promise<boolean> {
  const { count } = await prisma.conversa.updateMany({ where: { id: conversaId, status: 'BOT' }, data: { fluxoEstado: estado as unknown as Prisma.InputJsonObject } });
  return count > 0;
}

/** O Sankhya não respondeu sobre o parceiro: aviso, sem dado do ERP, e a conversa vai para a equipe */
async function semParceiroConferido(conversaId: number, estado: EstadoFluxo, texto: string, departamentoPadraoId: number | null) {
  if (!(await gravarEstado(conversaId, estado))) return;
  await enfileirar({ conversaId, origem: 'BOT', conteudo: { tipo: 'texto', texto } });
  const { count } = await prisma.conversa.updateMany({
    where: { id: conversaId, status: 'BOT' },
    data: { status: 'FILA', departamentoId: departamentoPadraoId, operadorId: null },
  });
  if (count) await registrarEventoSistema(conversaId, 'Não foi possível conferir o parceiro no Sankhya: nenhum dado do ERP foi enviado.');
}

/** Parceiro inativo/bloqueado no Sankhya: só a recusa fixa (sem nada do ERP) e a conversa vai para a equipe */
async function bloquearParceiroInativo(conversaId: number, estado: EstadoFluxo, departamentoPadraoId: number | null) {
  if (!(await gravarEstado(conversaId, estado))) return;
  await enfileirar({ conversaId, origem: 'BOT', conteudo: { tipo: 'texto', texto: TEXTOS_ACESSO.negado } });
  const { count } = await prisma.conversa.updateMany({
    where: { id: conversaId, status: 'BOT' },
    data: { status: 'FILA', departamentoId: departamentoPadraoId, operadorId: null },
  });
  if (count) await registrarEventoSistema(conversaId, 'Parceiro inativo/bloqueado no Sankhya: nenhum dado do ERP foi enviado. Confira o cadastro do parceiro.');
}

/** Consulta ao ERP pedida pelo passo "Consulta de produto": falha vira aviso + atendente (nunca dado inventado) */
export async function resultadoConsulta(empresaId: number, busca: string, tabela: string, uf: string | null): Promise<ResultadoConsultaFluxo> {
  try {
    const { produtos, config } = await consultarErp(empresaId, busca);
    return montarResultadoConsulta(produtos, tabelaDoEstado(config.tabelas, tabela, uf), busca);
  } catch (e) {
    console.error('[fluxo] consulta ao ERP falhou:', (e as Error).message);
    return { falhou: true };
  }
}

/** Se o motor pediu uma consulta, faz e continua o fluxo; as saídas das duas etapas vão juntas, na ordem */
async function comConsulta(definicao: Definicao, r: ResultadoFluxo, ctx: ContextoFluxo, empresaId: number, uf: string | null, parceiroDesconhecido = false): Promise<ResultadoFluxo> {
  if (r.acao?.tipo !== 'consultar') return r;
  // Sem saber se o parceiro está ativo, o bot age como com o ERP fora do ar: avisa e chama atendente
  const resultado = parceiroDesconhecido ? { falhou: true as const } : await resultadoConsulta(empresaId, r.acao.busca, r.acao.tabela, uf);
  const depois = continuarAposConsulta(definicao, r.estado, resultado, ctx);
  return { ...depois, saidas: [...r.saidas, ...depois.saidas] };
}

/**
 * Para onde a conversa vai na fila. Vendedor: fica com ele (operadorId) no departamento padrão;
 * sem vendedor ativo, só o departamento padrão. Departamento apagado depois de publicar → padrão.
 */
async function resolverDestino(
  destino: DestinoTransferencia,
  empresaId: number,
  vendedorId: number | null,
  departamentoPadraoId: number | null,
): Promise<{ departamentoId: number | null; operadorId: number | null }> {
  if (destino.tipo === 'vendedor') return { departamentoId: departamentoPadraoId, operadorId: vendedorId };
  if (destino.tipo === 'departamento') {
    const existe = await prisma.departamento.findFirst({ where: { id: destino.departamentoId, empresaId }, select: { id: true } });
    if (existe) return { departamentoId: existe.id, operadorId: null };
  }
  return { departamentoId: departamentoPadraoId, operadorId: null };
}
