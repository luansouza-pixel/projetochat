import type { Canal, Prisma, StatusMensagem } from '@prisma/client';
import { decidirAcesso } from '../acesso/decidir';
import { salvarArquivo } from '../arquivos/armazenamento';
import { TEXTOS_ACESSO } from '../acesso/textos';
import { gerarProtocolo, registrarEventoSistema } from '../conversas';
import { executarFluxo, fluxoDoCanal } from '../fluxo/executar';
import { prisma } from '../prisma';
import { chaveTelefone } from '../telefone';
import { enfileirar } from './fila';
import { esquecerNaoCadastrado, guardarNaoCadastrado } from './naoCadastrados';
import type { ProvedorWhatsApp } from './provedor';
import { textoDaEntrada, type MensagemEntrada, type StatusEntrega } from './tipos';

// Recebimento de mensagens do WhatsApp com controle de acesso.
// Nenhuma informação de negócio sai para quem não está autorizado: o não autorizado recebe
// só a recusa fixa, sem contato nem conversa no painel.

type TipoEvento =
  | 'ACESSO_NEGADO'
  /** Não autorizado que insistiu dentro de 24h: registrado, mas sem nova resposta */
  | 'ACESSO_NEGADO_REPETIDO'
  | 'CODIGO_PEDIDO'
  | 'CODIGO_ERRADO'
  | 'CODIGO_BLOQUEADO'
  | 'CODIGO_EXPIRADO'
  | 'ACESSO_ATIVADO';

function registrarEvento(dados: {
  empresaId: number;
  telefoneChave: string;
  numeroAutorizadoId?: number;
  tipo: TipoEvento;
  dados?: Prisma.InputJsonValue;
  criadoEm: Date;
}) {
  return prisma.eventoBot.create({ data: { ...dados, numeroAutorizadoId: dados.numeroAutorizadoId ?? null } });
}

// Mensagens do mesmo remetente são tratadas uma de cada vez (álbum de fotos chega em POSTs simultâneos;
// uma rajada de códigos não pode ler a contagem de tentativas desatualizada). Vale dentro deste processo:
// o painel roda numa instância só (a fila de saída também roda aqui).
const travas: Map<string, Promise<void>> = ((globalThis as unknown as { __travasRecebimento?: Map<string, Promise<void>> })
  .__travasRecebimento ??= new Map());

async function emSerie(chave: string, tarefa: () => Promise<void>): Promise<void> {
  const anterior = travas.get(chave) ?? Promise.resolve();
  const atual = anterior.then(tarefa);
  const fim = atual.catch(() => undefined);
  travas.set(chave, fim);
  try {
    await atual;
  } finally {
    if (travas.get(chave) === fim) travas.delete(chave);
  }
}

export function receberMensagem(canal: Canal, msg: MensagemEntrada, agora: Date, provedor: ProvedorWhatsApp): Promise<void> {
  return emSerie(`${canal.empresaId}:${chaveTelefone(msg.de)}`, () => processarRecebida(canal, msg, agora, provedor));
}

/**
 * Mensagens que esperavam o cadastro do número (canal QR Code): todas entram na conversa,
 * mas só a última passa pelo fluxo, para o bot não responder uma vez a cada mensagem antiga.
 */
export function receberGuardadas(canal: Canal, msgs: MensagemEntrada[], agora: Date, provedor: ProvedorWhatsApp): Promise<void> {
  const ultima = msgs[msgs.length - 1];
  return emSerie(`${canal.empresaId}:${chaveTelefone(ultima.de)}`, async () => {
    const telefoneChave = chaveTelefone(ultima.de);
    const autorizado = await prisma.numeroAutorizado.findUniqueOrThrow({ where: { empresaId_telefoneChave: { empresaId: canal.empresaId, telefoneChave } } });
    for (const msg of msgs.slice(0, -1)) await gravarEntrada(canal, autorizado, msg, msg.recebidaEm, provedor);
    await processarRecebida(canal, ultima, agora, provedor);
  });
}

async function processarRecebida(canal: Canal, msg: MensagemEntrada, agora: Date, provedor: ProvedorWhatsApp): Promise<void> {
  // Idempotência: o provedor reenvia o mesmo evento quando não recebe 200 a tempo
  if (await prisma.mensagem.findUnique({ where: { externoId: msg.wamid }, select: { id: true } })) return;

  const empresaId = canal.empresaId;
  const telefoneChave = chaveTelefone(msg.de);
  const [autorizado, config] = await Promise.all([
    prisma.numeroAutorizado.findUnique({ where: { empresaId_telefoneChave: { empresaId, telefoneChave } } }),
    prisma.configBot.findUnique({ where: { empresaId } }),
  ]);

  if (!autorizado || !autorizado.ativo) {
    // WhatsApp comum de teste (QR Code) costuma ser um número pessoal: quem não está cadastrado
    // (amigos, família) não recebe recusa e nada dele é gravado. Fica só em memória, para o gestor
    // cadastrar pela lista de conversas; quem foi desativado de propósito nem aparece lá
    if (canal.provedor === 'WHATSAPP_QRCODE') {
      if (!autorizado) guardarNaoCadastrado(canal, msg);
      return;
    }
    await recusar(empresaId, telefoneChave, autorizado?.id, msg, agora, provedor);
    return;
  }

  esquecerNaoCadastrado(canal.id, msg.de);
  const conversaId = await gravarEntrada(canal, autorizado, msg, agora, provedor);
  if (conversaId === null) return; // mensagem repetida gravada por outra requisição em paralelo

  const decisao = decidirAcesso(
    { exigirCodigo: config?.exigirCodigoAtivacao ?? true, autorizado, ultimoNegadoEm: null },
    msg.texto,
    agora,
  );
  const evento = (tipo: TipoEvento) =>
    registrarEvento({ empresaId, telefoneChave, numeroAutorizadoId: autorizado.id, tipo, criadoEm: agora });
  const responder = (texto: string) => enfileirar({ conversaId, origem: 'BOT', conteudo: { tipo: 'texto', texto } });
  // Textos do controle de acesso: a fila deixa sair para quem está cadastrado e ainda não ativou
  const responderAcesso = (texto: string) => enfileirar({ conversaId, origem: 'BOT', conteudo: { tipo: 'texto', texto, acesso: true } });
  const departamentoPadraoId = config?.departamentoPadraoId ?? null;
  // Acesso liberado: o fluxo do canal conduz a conversa; sem fluxo, direto para a fila
  const passarPeloFluxo = async (texto: string | undefined) => {
    const conduzida = await executarFluxo({ conversaId, canal, autorizado, texto, agora, departamentoPadraoId });
    if (!conduzida) await encaminharParaFila(conversaId, departamentoPadraoId);
  };

  switch (decisao.acao) {
    case 'pedirCodigo':
      await responderAcesso(TEXTOS_ACESSO.pedirCodigo);
      await evento('CODIGO_PEDIDO');
      return;
    case 'codigoExpirado':
      await responderAcesso(TEXTOS_ACESSO.codigoExpirado);
      await evento('CODIGO_EXPIRADO');
      return;
    case 'codigoErrado':
    case 'codigoBloqueado': {
      // Só conta tentativa quando a pessoa digitou um código (6 dígitos); bloqueado sem tentativa nova não incrementa
      const digitouCodigo = /^\d{6}$/.test((msg.texto ?? '').replace(/\s/g, ''));
      if (digitouCodigo && autorizado.tentativasCodigo < 5) {
        await prisma.numeroAutorizado.update({ where: { id: autorizado.id }, data: { tentativasCodigo: { increment: 1 } } });
      }
      if (decisao.acao === 'codigoErrado') {
        await responderAcesso(TEXTOS_ACESSO.codigoErrado.replace('{restantes}', String(decisao.restantes)));
        await evento('CODIGO_ERRADO');
      } else {
        await responderAcesso(TEXTOS_ACESSO.codigoBloqueado);
        await evento('CODIGO_BLOQUEADO');
      }
      return;
    }
    case 'ativar': {
      await prisma.numeroAutorizado.update({
        where: { id: autorizado.id },
        data: { ativadoEm: agora, codigoHash: null, codigoExpiraEm: null, tentativasCodigo: 0 },
      });
      if (!(await fluxoDoCanal(canal))) {
        // Estado primeiro: se a resposta falhar, o contato já está ativado e na fila
        await encaminharParaFila(conversaId, departamentoPadraoId);
        await evento('ACESSO_ATIVADO');
        await responder(TEXTOS_ACESSO.ativado);
        return;
      }
      await evento('ACESSO_ATIVADO');
      // O "ativado" entra na fila antes das boas-vindas do fluxo (a fila envia na ordem gravada).
      // O código digitado não é resposta de nada: o fluxo começa do início.
      await responder(TEXTOS_ACESSO.ativadoComFluxo);
      await passarPeloFluxo(undefined);
      return;
    }
    case 'liberado':
      await passarPeloFluxo(msg.texto);
      return;
    case 'negar':
    case 'ignorar':
      // não acontece: autorizado ativo nunca é negado
      return;
  }
}

async function recusar(
  empresaId: number,
  telefoneChave: string,
  numeroAutorizadoId: number | undefined,
  msg: MensagemEntrada,
  agora: Date,
  provedor: ProvedorWhatsApp,
) {
  // Mesmo wamid já tratado (reenvio do provedor)
  const repetida = await prisma.eventoBot.findFirst({
    where: {
      empresaId,
      telefoneChave,
      tipo: { in: ['ACESSO_NEGADO', 'ACESSO_NEGADO_REPETIDO'] },
      dados: { path: ['wamid'], equals: msg.wamid },
    },
    select: { id: true },
  });
  if (repetida) return;

  const ultimoAviso = await prisma.eventoBot.findFirst({
    where: { empresaId, telefoneChave, tipo: 'ACESSO_NEGADO' },
    orderBy: { criadoEm: 'desc' },
    select: { criadoEm: true },
  });
  const decisao = decidirAcesso({ exigirCodigo: true, autorizado: null, ultimoNegadoEm: ultimoAviso?.criadoEm ?? null }, msg.texto, agora);
  const ignorado = decisao.acao === 'ignorar';

  await registrarEvento({
    empresaId,
    telefoneChave,
    numeroAutorizadoId,
    tipo: ignorado ? 'ACESSO_NEGADO_REPETIDO' : 'ACESSO_NEGADO',
    dados: { wamid: msg.wamid },
    criadoEm: agora,
  });
  if (ignorado) return;

  try {
    await provedor.enviar(msg.de, { tipo: 'texto', texto: TEXTOS_ACESSO.negado });
  } catch (erro) {
    console.error('[webhook] falha ao enviar recusa de acesso', (erro as Error).message);
  }
}

const EXTENSOES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'application/pdf': 'pdf',
};

/**
 * Baixa e guarda a mídia de um remetente JÁ AUTORIZADO. Falha no download não impede o atendimento:
 * a mensagem fica com o marcador ([imagem]) e sem arquivo.
 */
async function guardarMidia(empresaId: number, msg: MensagemEntrada, provedor: ProvedorWhatsApp): Promise<number | null> {
  if (msg.tipo !== 'midia' || !msg.midia) return null;
  try {
    const { dados, mime } = await provedor.baixarMidia(msg.midia);
    const nome = msg.midia.nome || `${msg.midia.tipo}.${EXTENSOES[mime] ?? 'bin'}`;
    const arquivo = await salvarArquivo({ empresaId, dados, nome, mime, enviadoPorId: null });
    return arquivo.id;
  } catch (erro) {
    console.error('[receber] mídia indisponível', msg.wamid, (erro as Error).message);
    return null;
  }
}

/** Grava a mensagem recebida na conversa aberta do contato (ou abre uma). Devolve null se o wamid já existia. */
async function gravarEntrada(
  canal: Canal,
  autorizado: { nome: string; filialId: number | null },
  msg: MensagemEntrada,
  agora: Date,
  provedor: ProvedorWhatsApp,
): Promise<number | null> {
  const contato = await prisma.contato.upsert({
    where: { empresaId_telefone: { empresaId: canal.empresaId, telefone: msg.de } },
    create: { empresaId: canal.empresaId, telefone: msg.de, nome: autorizado.nome },
    update: {},
  });

  const conversa =
    (await prisma.conversa.findFirst({
      where: { contatoId: contato.id, canalId: canal.id, status: { not: 'FINALIZADO' } },
      orderBy: { abertaEm: 'desc' },
    })) ??
    (await prisma.conversa.create({
      data: {
        empresaId: canal.empresaId,
        canalId: canal.id,
        contatoId: contato.id,
        filialId: canal.filialId ?? autorizado.filialId,
        protocolo: gerarProtocolo(),
        status: 'BOT',
      },
    }));

  const texto = textoDaEntrada(msg);
  const arquivoId = await guardarMidia(canal.empresaId, msg, provedor);
  const tipo = msg.tipo === 'midia' && msg.midia ? msg.midia.tipo : msg.tipo;
  try {
    await prisma.$transaction([
      prisma.mensagem.create({
        data: {
          conversaId: conversa.id,
          direcao: 'ENTRADA',
          origem: 'CONTATO',
          tipo,
          texto,
          arquivoId,
          ...(msg.tipo === 'localizacao' && msg.localizacao ? { conteudo: { tipo: 'localizacao', localizacao: msg.localizacao } } : {}),
          externoId: msg.wamid,
          status: 'RECEBIDA',
          criadoEm: agora,
        },
      }),
      prisma.conversa.update({
        where: { id: conversa.id },
        data: { ultimaMensagem: texto.slice(0, 200), ultimaMensagemEm: agora, naoLidas: { increment: 1 } },
      }),
    ]);
  } catch (erro) {
    // Arquivo baixado para uma mensagem que não foi gravada: sai na limpeza (solto há mais de 24h)
    if ((erro as { code?: string }).code === 'P2002') return null;
    throw erro;
  }
  return conversa.id;
}

async function encaminharParaFila(conversaId: number, departamentoId: number | null) {
  const { count } = await prisma.conversa.updateMany({
    where: { id: conversaId, status: 'BOT' },
    data: { status: 'FILA', departamentoId },
  });
  if (count) await registrarEventoSistema(conversaId, 'Contato autorizado encaminhado para a fila.');
}

const ORDEM_STATUS: Partial<Record<StatusMensagem, number>> = { ENVIADA: 1, ENTREGUE: 2, LIDA: 3 };

/** Atualiza o status de entrega de uma mensagem enviada. Nunca rebaixa (lida não volta a entregue). */
export async function aplicarStatus(st: StatusEntrega): Promise<void> {
  const mensagem = await prisma.mensagem.findUnique({ where: { externoId: st.wamid }, select: { id: true, status: true } });
  if (!mensagem) return;
  if (st.status === 'ERRO') {
    await prisma.mensagem.update({ where: { id: mensagem.id }, data: { status: 'ERRO', erro: st.erro ?? 'Falha na entrega' } });
    return;
  }
  const atual = ORDEM_STATUS[mensagem.status] ?? 0;
  if (ORDEM_STATUS[st.status]! > atual) {
    await prisma.mensagem.update({ where: { id: mensagem.id }, data: { status: st.status } });
  }
}
