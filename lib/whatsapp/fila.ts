import { Prisma, type Canal, type Mensagem, type OrigemMensagem } from '@prisma/client';
import { motivoSemAcesso } from '../acesso/verificar';
import { ErroArquivoAusente, lerArquivo } from '../arquivos/armazenamento';
import { prisma } from '../prisma';
import { ErroEnvio, MSG_ARQUIVO_AUSENTE, provedorDoCanal, type AnexoSaida, type ProvedorWhatsApp } from './provedor';
import { textoDaSaida, type ConteudoSaida } from './tipos';

// Fila de saída: toda mensagem para o WhatsApp é gravada como PENDENTE e enviada por processarFila(),
// que roda logo após cada enfileiramento e a cada 10 s (instrumentation.ts).
// A reserva PENDENTE → ENVIANDO com updateMany garante que dois processadores não enviem a mesma mensagem.
// Dentro de uma conversa só a mais antiga não enviada pode sair: as seguintes esperam, para manter a ordem.
// Antes de cada envio confere de novo o acesso do número e a janela de 24h.

export const MSG_FORA_DA_JANELA =
  'Fora da janela de 24h do WhatsApp: o cliente precisa enviar uma mensagem primeiro.';
export const MSG_ANTERIOR_A_INTEGRACAO = 'Não enviada: mensagem gravada antes da integração com o WhatsApp.';

const JANELA_MS = 24 * 3600 * 1000;
const ATRASOS_SEGUNDOS = [30, 120, 600, 1800, 7200];
const TRAVA_MS = 5 * 60 * 1000;
const LOTE = 20;
/** Quantas pendentes olhar por rodada para achar as primeiras de cada conversa */
const VARREDURA = 200;
const RODADAS_MAX = 50;
const INTERVALO_MS = 10000;

/** Ajustes de execução. Os testes desligam o processamento automático para controlar o provedor. */
export const opcoesFila = { processarAoEnfileirar: true };

export function dentroDaJanela(ultimaEntradaEm: Date | null, agora: Date): boolean {
  return !!ultimaEntradaEm && agora.getTime() - ultimaEntradaEm.getTime() <= JANELA_MS;
}

/** Quando tentar de novo depois da N-ésima falha; null = desistir. */
export function proximaTentativa(tentativas: number, agora: Date): Date | null {
  const atraso = ATRASOS_SEGUNDOS[tentativas - 1];
  return atraso === undefined ? null : new Date(agora.getTime() + atraso * 1000);
}

export async function enfileirar(dados: {
  conversaId: number;
  origem: OrigemMensagem;
  conteudo: ConteudoSaida;
  autorId?: number;
}): Promise<Mensagem> {
  const { conteudo } = dados;
  const texto = textoDaSaida(conteudo);
  const tipo = conteudo.tipo === 'midia' ? conteudo.midia : conteudo.tipo;
  const [mensagem] = await prisma.$transaction([
    prisma.mensagem.create({
      data: {
        conversaId: dados.conversaId,
        direcao: 'SAIDA',
        origem: dados.origem,
        tipo,
        texto,
        arquivoId: conteudo.tipo === 'midia' ? conteudo.arquivoId : null,
        conteudo: dados.conteudo,
        autorId: dados.autorId ?? null,
        status: 'PENDENTE',
      },
    }),
    prisma.conversa.update({
      where: { id: dados.conversaId },
      data: { ultimaMensagem: texto.slice(0, 200), ultimaMensagemEm: new Date() },
    }),
  ]);
  if (opcoesFila.processarAoEnfileirar) {
    processarFila().catch((erro) => console.error('[fila] falha ao processar', erro));
  }
  return mensagem;
}

async function ultimaEntradaDoContato(contatoId: number): Promise<Date | null> {
  const ultima = await prisma.mensagem.findFirst({
    where: { direcao: 'ENTRADA', conversa: { contatoId } },
    orderBy: { criadoEm: 'desc' },
    select: { criadoEm: true },
  });
  return ultima?.criadoEm ?? null;
}

/**
 * Por que nada pode sair agora para o contato da conversa (null = pode).
 * Usado na fila e na hora em que o atendente responde, para ele ver o motivo na hora.
 */
export async function motivoParaNaoEnviar(
  conversa: { empresaId: number; contatoId: number; canalId: number | null; contato: { telefone: string } },
  agora: Date,
  textoDeAcesso = false,
): Promise<string | null> {
  if (!conversa.canalId) return 'Conversa sem canal de WhatsApp.';
  const semAcesso = await motivoSemAcesso(conversa.empresaId, conversa.contato.telefone, textoDeAcesso);
  if (semAcesso) return semAcesso;
  if (!dentroDaJanela(await ultimaEntradaDoContato(conversa.contatoId), agora)) return MSG_FORA_DA_JANELA;
  return null;
}

/**
 * Envia o que estiver pendente. `agora` só é informado nos testes; sem ele cada rodada usa a hora atual.
 */
export async function processarFila(
  agora?: Date,
  provedorPara: (canal: Canal) => ProvedorWhatsApp = provedorDoCanal,
): Promise<number> {
  const momento = () => agora ?? new Date();

  // Mensagens travadas por um processador que caiu no meio do envio voltam para a fila
  await prisma.mensagem.updateMany({
    where: { status: 'ENVIANDO', enviandoDesde: { lt: new Date(momento().getTime() - TRAVA_MS) } },
    data: { status: 'PENDENTE', enviandoDesde: null },
  });
  // Respostas gravadas antes da integração não têm conteúdo para o provedor: não são enviadas
  await prisma.mensagem.updateMany({
    where: { status: 'PENDENTE', direcao: 'SAIDA', interna: false, conteudo: { equals: Prisma.DbNull } },
    data: { status: 'ERRO', erro: MSG_ANTERIOR_A_INTEGRACAO },
  });

  // Uma rodada envia no máximo a primeira de cada conversa; repete enquanto houver o que enviar
  let total = 0;
  for (let rodada = 0; rodada < RODADAS_MAX; rodada++) {
    const processadas = await processarRodada(momento(), provedorPara);
    total += processadas;
    if (!processadas) break;
  }
  return total;
}

/** IDs das pendentes prontas para sair: só a mais antiga ainda não enviada de cada conversa. */
async function primeirasDaFila(agora: Date): Promise<number[]> {
  const pendentes = await prisma.mensagem.findMany({
    where: {
      status: 'PENDENTE',
      direcao: 'SAIDA',
      interna: false,
      OR: [{ proximaTentativaEm: null }, { proximaTentativaEm: { lte: agora } }],
    },
    orderBy: { id: 'asc' },
    take: VARREDURA,
    select: { id: true, conversaId: true },
  });
  if (!pendentes.length) return [];

  // Inclui as que aguardam nova tentativa e as em envio: enquanto existirem, as seguintes da conversa esperam
  const maisAntigas = await prisma.mensagem.groupBy({
    by: ['conversaId'],
    where: {
      conversaId: { in: [...new Set(pendentes.map((p) => p.conversaId))] },
      direcao: 'SAIDA',
      interna: false,
      status: { in: ['PENDENTE', 'ENVIANDO'] },
    },
    _min: { id: true },
  });
  const primeiraDa = new Map(maisAntigas.map((g) => [g.conversaId, g._min.id]));
  return pendentes
    .filter((p) => primeiraDa.get(p.conversaId) === p.id)
    .slice(0, LOTE)
    .map((p) => p.id);
}

async function processarRodada(agora: Date, provedorPara: (canal: Canal) => ProvedorWhatsApp): Promise<number> {
  let processadas = 0;
  for (const id of await primeirasDaFila(agora)) {
    const reserva = await prisma.mensagem.updateMany({
      where: { id, status: 'PENDENTE' },
      data: { status: 'ENVIANDO', enviandoDesde: agora },
    });
    if (reserva.count !== 1) continue; // outro processador pegou
    processadas++;
    await enviarReservada(id, agora, provedorPara);
  }
  return processadas;
}

async function enviarReservada(id: number, agora: Date, provedorPara: (canal: Canal) => ProvedorWhatsApp) {
  const mensagem = await prisma.mensagem.findUniqueOrThrow({
    where: { id },
    include: { conversa: { include: { canal: true, contato: { select: { telefone: true } } } } },
  });
  const { conversa } = mensagem;
  const finalizar = (dados: { status: 'ENVIADA' | 'ERRO' | 'PENDENTE'; erro?: string | null; externoId?: string; tentativas?: number; proximaTentativaEm?: Date | null }) =>
    prisma.mensagem.update({ where: { id }, data: { ...dados, enviandoDesde: null } });

  const conteudo: ConteudoSaida = (mensagem.conteudo as ConteudoSaida | null) ?? { tipo: 'texto', texto: mensagem.texto ?? '' };
  const motivo = await motivoParaNaoEnviar(conversa, agora, conteudo.tipo === 'texto' && conteudo.acesso === true);
  if (motivo || !conversa.canal) return finalizar({ status: 'ERRO', erro: motivo ?? 'Conversa sem canal de WhatsApp.' });

  // Mídia: os bytes saem do disco na hora do envio; sem o arquivo não adianta tentar de novo
  let anexo: AnexoSaida | undefined;
  try {
    if (conteudo.tipo === 'midia') {
      const arquivo = await prisma.arquivo.findUnique({ where: { id: conteudo.arquivoId } });
      if (!arquivo) throw new ErroArquivoAusente();
      try {
        anexo = { dados: await lerArquivo(arquivo), mime: arquivo.mime, nome: arquivo.nome };
      } catch (erro) {
        if (erro instanceof ErroArquivoAusente) throw erro;
        // Leitura falhou agora (arquivo travado, disco ocupado...): tenta de novo mais tarde, contando a tentativa
        console.error('[fila] não foi possível ler o arquivo', conteudo.arquivoId, (erro as Error).message);
        throw new ErroEnvio('Não foi possível ler o arquivo agora; nova tentativa em breve.', 0, false);
      }
    }
    const { wamid } = await provedorPara(conversa.canal).enviar(conversa.contato.telefone, conteudo, anexo);
    return finalizar({ status: 'ENVIADA', externoId: wamid, erro: null });
  } catch (erro) {
    if (erro instanceof ErroArquivoAusente) return finalizar({ status: 'ERRO', erro: MSG_ARQUIVO_AUSENTE, tentativas: mensagem.tentativas + 1 });
    const texto = (erro as Error).message || 'Falha no envio';
    const tentativas = mensagem.tentativas + 1;
    const definitivo = !(erro instanceof ErroEnvio) || erro.definitivo;
    const proxima = definitivo ? null : proximaTentativa(tentativas, agora);
    if (!proxima) return finalizar({ status: 'ERRO', erro: texto, tentativas });
    return finalizar({ status: 'PENDENTE', erro: texto, tentativas, proximaTentativaEm: proxima });
  }
}

/** Inicia o processamento periódico (uma vez por processo). Chamado por instrumentation.ts. */
export function iniciarProcessadorFila() {
  const global = globalThis as unknown as { __filaWhatsApp?: NodeJS.Timeout };
  if (global.__filaWhatsApp) return;
  let rodando = false;
  global.__filaWhatsApp = setInterval(() => {
    if (rodando) return;
    rodando = true;
    processarFila()
      .catch((erro) => console.error('[fila] falha ao processar', erro))
      .finally(() => {
        rodando = false;
      });
  }, INTERVALO_MS);
}
