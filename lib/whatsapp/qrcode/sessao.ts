import { existsSync } from 'fs';
import { rm } from 'fs/promises';
import path from 'path';
import type { StatusCanal } from '@prisma/client';
import { prisma } from '../../prisma';
import { provedorDoCanal } from '../provedor';
import { aplicarStatus, receberMensagem } from '../receber';
import { lerMensagemBaileys, lerStatusBaileys, telefoneDoJid, type MensagemBaileys } from './converter';

// Sessões do WhatsApp comum conectado por QR Code (só testes). Um socket por canal, mantido em
// globalThis para o recarregamento do `next dev` não abrir um segundo socket para o mesmo número.
// Mensagens e status seguem o mesmo caminho do canal oficial (receber.ts).

export type EstadoConexao = {
  status: 'DESCONECTADO' | 'AGUARDANDO_QR' | 'CONECTANDO' | 'CONECTADO' | 'ERRO';
  qr?: string;
  numero?: string;
  erro?: string;
};

/** O que o painel usa do socket da biblioteca */
export type SocketWhatsApp = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ev: { on(evento: string, fn: (dados: any) => void): void };
  user?: { id: string } | null;
  sendMessage(jid: string, conteudo: Record<string, unknown>): Promise<{ key: { id?: string | null } } | undefined>;
  logout(): Promise<void>;
  end(erro?: Error): void;
};

export const MSG_QR_EXPIRADO = 'O QR Code expirou sem ser lido. Clique em "Gerar QR Code" para tentar de novo.';

export type FabricaSocket = (pasta: string) => Promise<{ sock: SocketWhatsApp; salvarCredenciais: () => Promise<void> }>;

type Sessao = {
  canalId: number;
  sock?: SocketWhatsApp;
  estado: EstadoConexao;
  /** desconectar() foi chamado: nada mais reconecta */
  encerrada: boolean;
  tentativas: number;
  timer?: ReturnType<typeof setTimeout>;
  abrindo?: Promise<void>;
};

type Config = { fabrica?: FabricaSocket; apagarPasta?: (pasta: string) => Promise<void>; pastaBase: string; esperaReconexaoMs: (tentativa: number) => number };

const global = globalThis as unknown as { __sessoesWhatsApp?: Map<number, Sessao>; __configSessoesWhatsApp?: Config };
const sessoes = (global.__sessoesWhatsApp ??= new Map());
const config = (global.__configSessoesWhatsApp ??= {
  pastaBase: path.join(process.cwd(), '.whatsapp-sessao'),
  esperaReconexaoMs: (n) => Math.min(1000 * 2 ** n, 60000),
});

const registrarErro = (onde: string) => (erro: unknown) => console.error(`[whatsapp-qrcode] ${onde}`, (erro as Error)?.message ?? erro);

/** Troca a biblioteca, a pasta das sessões ou a espera de reconexão (testes). */
export function configurarSessoes(o: Partial<Config>) {
  Object.assign(config, o);
}

export function pastaDoCanal(canalId: number) {
  return path.join(config.pastaBase, `canal-${canalId}`);
}

export function estadoConexao(canalId: number): EstadoConexao {
  return sessoes.get(canalId)?.estado ?? { status: 'DESCONECTADO' };
}

export function socketConectado(canalId: number): SocketWhatsApp | null {
  const s = sessoes.get(canalId);
  return s?.estado.status === 'CONECTADO' && s.sock ? s.sock : null;
}

// Logo depois de conectar, a biblioteca ainda grava o histórico na pasta: apagar pode falhar (ENOTEMPTY)
const apagarPastaDoDisco = (pasta: string) => rm(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

/** Apaga a sessão salva. Se não der agora, tenta mais uma vez depois: uma falha aqui não pode impedir a desconexão. */
async function apagarSessao(canalId: number): Promise<void> {
  const apagar = config.apagarPasta ?? apagarPastaDoDisco;
  try {
    await apagar(pastaDoCanal(canalId));
  } catch (erro) {
    registrarErro('apagar sessão (nova tentativa em 1 minuto)')(erro);
    setTimeout(() => {
      if (!sessoes.has(canalId)) apagar(pastaDoCanal(canalId)).catch(registrarErro('apagar sessão'));
    }, 60_000).unref();
  }
}

const temCredencial = (canalId: number) => existsSync(path.join(pastaDoCanal(canalId), 'creds.json'));

/** Abre (ou reaproveita) a sessão do canal. O QR Code aparece em estadoConexao(). */
export async function conectar(canalId: number): Promise<EstadoConexao> {
  const atual = sessoes.get(canalId);
  if (atual && !atual.encerrada && (atual.sock || atual.abrindo || atual.timer)) return atual.estado;
  const sessao: Sessao = { canalId, estado: { status: 'CONECTANDO' }, encerrada: false, tentativas: 0 };
  sessoes.set(canalId, sessao);
  await abrir(sessao, true);
  return sessao.estado;
}

/** Sai do WhatsApp (o aparelho some de "Aparelhos conectados"), apaga a sessão salva e não reconecta. */
export async function desconectar(canalId: number): Promise<void> {
  const sessao = sessoes.get(canalId);
  if (sessao) {
    sessao.encerrada = true;
    if (sessao.timer) clearTimeout(sessao.timer);
    await sessao.abrindo?.catch(() => undefined);
    const sock = sessao.sock;
    sessao.sock = undefined;
    if (sock) {
      await sock.logout().catch(registrarErro('logout'));
      try {
        sock.end();
      } catch {
        // já fechado
      }
    }
    sessoes.delete(canalId);
  }
  await marcarCanal(canalId, 'DESCONECTADO');
  await apagarSessao(canalId);
}

/** Ao subir o painel: reconecta os canais QR Code ativos que têm sessão salva. */
export async function reconectarSalvas(): Promise<void> {
  const canais = await prisma.canal.findMany({ where: { provedor: 'WHATSAPP_QRCODE', ativo: true }, select: { id: true } });
  for (const { id } of canais) {
    if (temCredencial(id)) await conectar(id).catch(registrarErro(`reconectar canal ${id}`));
  }
}

/** Fecha os sockets em memória sem sair do WhatsApp (testes). */
export function encerrarSessoesEmMemoria() {
  for (const sessao of sessoes.values()) {
    sessao.encerrada = true;
    if (sessao.timer) clearTimeout(sessao.timer);
    try {
      sessao.sock?.end();
    } catch {
      // já fechado
    }
  }
  sessoes.clear();
}

async function abrir(sessao: Sessao, primeiraVez = false) {
  sessao.abrindo = (async () => {
    // Restos de uma sessão encerrada (sem a credencial) atrapalhariam o novo QR Code
    if (primeiraVez && existsSync(pastaDoCanal(sessao.canalId)) && !temCredencial(sessao.canalId)) await apagarSessao(sessao.canalId);
    const fabrica = config.fabrica ?? (await import('./baileys')).fabricaBaileys;
    const { sock, salvarCredenciais } = await fabrica(pastaDoCanal(sessao.canalId));
    if (sessao.encerrada) {
      sock.end();
      return;
    }
    sessao.sock = sock;
    sock.ev.on('creds.update', () => salvarCredenciais().catch(registrarErro('salvar credenciais')));
    sock.ev.on('connection.update', (u) => tratarConexao(sessao, sock, u).catch(registrarErro('conexão')));
    sock.ev.on('messages.upsert', (e) => tratarMensagens(sessao.canalId, e).catch(registrarErro('mensagens')));
    sock.ev.on('messages.update', (lista) => tratarStatus(lista).catch(registrarErro('status')));
  })();
  try {
    await sessao.abrindo;
  } catch (erro) {
    sessao.estado = { status: 'ERRO', erro: (erro as Error).message };
    await marcarCanal(sessao.canalId, 'ERRO');
  } finally {
    sessao.abrindo = undefined;
  }
}

type AtualizacaoConexao = {
  qr?: string;
  connection?: 'open' | 'connecting' | 'close';
  lastDisconnect?: { error?: { output?: { statusCode?: number } } };
};

async function tratarConexao(sessao: Sessao, sock: SocketWhatsApp, u: AtualizacaoConexao) {
  if (sessao.sock !== sock || sessao.encerrada) return; // evento de um socket antigo
  if (u.qr) {
    sessao.estado = { status: 'AGUARDANDO_QR', qr: u.qr };
    await marcarCanal(sessao.canalId, 'PENDENTE');
  }
  if (u.connection === 'open') {
    sessao.tentativas = 0;
    sessao.estado = { status: 'CONECTADO', ...(telefoneDoJid(sock.user?.id) ? { numero: telefoneDoJid(sock.user?.id)! } : {}) };
    await marcarCanal(sessao.canalId, 'CONECTADO');
  }
  if (u.connection === 'close') {
    sessao.sock = undefined;
    if (u.lastDisconnect?.error?.output?.statusCode === 401) {
      // Saiu pelo celular (Aparelhos conectados → Desconectar): a sessão salva não vale mais
      sessao.encerrada = true;
      await marcarCanal(sessao.canalId, 'DESCONECTADO');
      await apagarSessao(sessao.canalId);
      sessoes.delete(sessao.canalId);
      return;
    }
    if (u.lastDisconnect?.error?.output?.statusCode === 408 && sessao.estado.status === 'AGUARDANDO_QR') {
      // Ninguém leu os QR Codes a tempo: para aqui (sem gerar códigos para sempre) até pedirem de novo
      sessao.estado = { status: 'DESCONECTADO', erro: MSG_QR_EXPIRADO };
      await marcarCanal(sessao.canalId, 'DESCONECTADO');
      return;
    }
    // Queda ou reinício pedido pelo WhatsApp (ex.: logo após ler o QR): reconecta com espera crescente
    sessao.estado = { status: 'CONECTANDO' };
    const espera = config.esperaReconexaoMs(sessao.tentativas++);
    sessao.timer = setTimeout(() => {
      sessao.timer = undefined;
      if (!sessao.encerrada) abrir(sessao).catch(registrarErro('reabrir'));
    }, espera);
  }
}

async function tratarMensagens(canalId: number, evento: { type?: string; messages?: MensagemBaileys[] }) {
  // 'append' = histórico sincronizado ao conectar: não é mensagem nova
  if (evento.type !== 'notify' || !evento.messages?.length) return;
  const canal = await prisma.canal.findUnique({ where: { id: canalId } });
  // Se o canal deixou de ser QR Code (ex.: virou 360dialog) com o socket ainda aberto, nada do celular
  // de testes entra: os contatos pessoais não podem receber a recusa pelo número oficial nem ser gravados
  if (!canal || !canal.ativo || canal.provedor !== 'WHATSAPP_QRCODE') return;
  for (const m of evento.messages) {
    const entrada = lerMensagemBaileys(m, new Date());
    // Sem dados da pessoa no registro: só para saber que chegou algo que o painel não consegue atender
    if (!entrada && m.message && !m.key.fromMe && m.key.remoteJid?.endsWith('@lid')) console.warn('[whatsapp-qrcode] mensagem sem telefone identificável: não entrou no atendimento');
    if (entrada) await receberMensagem(canal, entrada, new Date(), provedorDoCanal(canal));
  }
}

async function tratarStatus(lista: Parameters<typeof lerStatusBaileys>[0][]) {
  for (const u of lista ?? []) {
    const st = lerStatusBaileys(u);
    if (st) await aplicarStatus(st);
  }
}

function marcarCanal(canalId: number, status: StatusCanal) {
  return prisma.canal.updateMany({ where: { id: canalId }, data: { status } });
}
