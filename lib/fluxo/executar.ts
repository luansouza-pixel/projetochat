import type { Canal, Prisma } from '@prisma/client';
import { TEXTOS_ACESSO } from '../acesso/textos';
import { registrarEventoSistema } from '../conversas';
import { situacaoParceiro } from '../erp/parceiro';
import { prisma } from '../prisma';
import { enfileirar } from '../whatsapp/fila';
import { consultarErp } from '../erp/consultar';
import { textoProdutos } from '../erp/mapear';
import { avancar, continuarAposConsulta, type ContextoFluxo, type ResultadoConsultaFluxo, type ResultadoFluxo } from './motor';
import type { Definicao, DestinoTransferencia, EstadoFluxo } from './tipos';

// Fluxo do bot nas conversas do WhatsApp (spec §6.3). Roda só enquanto a conversa está no BOT,
// para contatos já liberados; as respostas saem pela fila de envio, na ordem.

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
  /** codParc: parceiro no Sankhya; inativo/bloqueado lá → nada do ERP sai para ele */
  autorizado: { id?: number; nome: string; vendedorId: number | null; codParc?: number | null; testador?: boolean; filialId?: number | null };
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

  const ctx: ContextoFluxo = { fluxoId: fluxo.id, versao: fluxo.versao, agora: p.agora, nome: p.autorizado.nome, vendedor: vendedor?.nome ?? null };
  const inicial = avancar(fluxo.definicao, lerEstado(conversa.fluxoEstado), { texto: p.texto }, ctx);

  // Antes de qualquer dado do ERP: parceiro inativo/bloqueado no Sankhya é tratado como não autorizado
  let parceiro: Awaited<ReturnType<typeof situacaoParceiro>> = 'sem_verificacao';
  if (inicial.acao?.tipo === 'consultar' && p.autorizado.codParc) {
    parceiro = await situacaoParceiro(p.canal.empresaId, p.autorizado.codParc);
    if (parceiro === 'inativo') {
      await bloquearParceiroInativo(p.conversaId, { ...inicial.estado, passo: null }, p.departamentoPadraoId);
      return true;
    }
  }
  const r = await comConsulta(fluxo.definicao, inicial, ctx, p.canal.empresaId, parceiro === 'desconhecido');

  // Estado primeiro: se um envio falhar, a próxima mensagem continua do ponto certo
  await prisma.conversa.update({ where: { id: p.conversaId }, data: { fluxoEstado: r.estado as unknown as Prisma.InputJsonObject } });
  for (const texto of r.saidas) await enfileirar({ conversaId: p.conversaId, origem: 'BOT', conteudo: { tipo: 'texto', texto } });

  if (r.acao?.tipo === 'transferir') {
    const destino = await resolverDestino(r.acao.destino, p.canal.empresaId, vendedor?.id ?? null, p.departamentoPadraoId);
    const { count } = await prisma.conversa.updateMany({ where: { id: p.conversaId, status: 'BOT' }, data: { status: 'FILA', ...destino } });
    if (count) await registrarEventoSistema(p.conversaId, notaTransferencia(r.estado.variaveis));
  } else if (r.acao?.tipo === 'encerrar') {
    const { count } = await prisma.conversa.updateMany({
      where: { id: p.conversaId, status: 'BOT' },
      data: { status: 'FINALIZADO', finalizadaEm: p.agora },
    });
    if (count) await registrarEventoSistema(p.conversaId, 'Conversa encerrada pelo fluxo.');
  }
  return true;
}

/** Parceiro inativo/bloqueado no Sankhya: só a recusa fixa (sem nada do ERP) e a conversa vai para a equipe */
async function bloquearParceiroInativo(conversaId: number, estado: EstadoFluxo, departamentoPadraoId: number | null) {
  await prisma.conversa.update({ where: { id: conversaId }, data: { fluxoEstado: estado as unknown as Prisma.InputJsonObject } });
  await enfileirar({ conversaId, origem: 'BOT', conteudo: { tipo: 'texto', texto: TEXTOS_ACESSO.negado } });
  const { count } = await prisma.conversa.updateMany({
    where: { id: conversaId, status: 'BOT' },
    data: { status: 'FILA', departamentoId: departamentoPadraoId, operadorId: null },
  });
  if (count) await registrarEventoSistema(conversaId, 'Parceiro inativo/bloqueado no Sankhya: nenhum dado do ERP foi enviado. Confira o cadastro do parceiro.');
}

/** Consulta ao ERP pedida pelo passo "Consulta de produto": falha vira aviso + atendente (nunca dado inventado) */
export async function resultadoConsulta(empresaId: number, busca: string, tabela: string): Promise<ResultadoConsultaFluxo> {
  try {
    const { produtos, config } = await consultarErp(empresaId, busca);
    const escolhida = config.tabelas.find((t) => t.codigo === tabela) ?? config.tabelas[0];
    return { texto: textoProdutos(produtos, escolhida, busca), encontrou: produtos.length > 0 };
  } catch (e) {
    console.error('[fluxo] consulta ao ERP falhou:', (e as Error).message);
    return { falhou: true };
  }
}

/** Se o motor pediu uma consulta, faz e continua o fluxo; as saídas das duas etapas vão juntas, na ordem */
async function comConsulta(definicao: Definicao, r: ResultadoFluxo, ctx: ContextoFluxo, empresaId: number, parceiroDesconhecido = false): Promise<ResultadoFluxo> {
  if (r.acao?.tipo !== 'consultar') return r;
  // Sem saber se o parceiro está ativo, o bot age como com o ERP fora do ar: avisa e chama atendente
  const resultado = parceiroDesconhecido ? { falhou: true as const } : await resultadoConsulta(empresaId, r.acao.busca, r.acao.tabela);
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
