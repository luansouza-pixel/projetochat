import { EventEmitter } from 'events';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { prisma } from '../lib/prisma';
import { enfileirar, opcoesFila, processarFila } from '../lib/whatsapp/fila';
import { MSG_QRCODE_DESLIGADO } from '../lib/whatsapp/qrcode/habilitado';
import { MSG_QRCODE_DESCONECTADO } from '../lib/whatsapp/provedor';
import {
  conectar,
  configurarSessoes,
  desconectar,
  encerrarSessoesEmMemoria,
  MSG_QR_EXPIRADO,
  estadoConexao,
  pastaDoCanal,
  type SocketWhatsApp,
} from '../lib/whatsapp/qrcode/sessao';
import { cifrar } from '../lib/cripto';
import handlerCanais from '../pages/api/canais';
import handlerCanal from '../pages/api/canais/[id]';
import handlerQrcode from '../pages/api/canais/[id]/qrcode';
import { autorizarNumero, chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin } from './banco';

opcoesFila.processarAoEnfileirar = false;

const INSTALADOR = '5511988887777';

class SocketFalso implements SocketWhatsApp {
  ev = new EventEmitter();
  user: { id: string } | null = null;
  enviados: { jid: string; texto: string }[] = [];
  falharEnvio = false;
  logout = vi.fn(async () => {});
  end = vi.fn();
  async sendMessage(jid: string, conteudo: { text: string }) {
    if (this.falharEnvio) throw new Error('Connection Closed');
    this.enviados.push({ jid, texto: conteudo.text });
    return { key: { id: `OUT${this.enviados.length}` } };
  }
  emitir(evento: string, dados: unknown) {
    this.ev.emit(evento, dados);
  }
}

let sockets: SocketFalso[];
let fabrica: ReturnType<typeof vi.fn>;
let canalId: number;
let empresaId: number;

beforeEach(async () => {
  await limparBanco();
  encerrarSessoesEmMemoria();
  vi.stubEnv('WHATSAPP_QRCODE', '1');
  sockets = [];
  fabrica = vi.fn(async (pasta: string) => {
    mkdirSync(pasta, { recursive: true });
    const sock = new SocketFalso();
    sockets.push(sock);
    return { sock, salvarCredenciais: async () => {} };
  });
  configurarSessoes({ fabrica, apagarPasta: undefined, pastaBase: mkdtempSync(path.join(tmpdir(), 'qrcode-teste-')), esperaReconexaoMs: () => 0 });
  ({ empresaId, canalId } = await criarEmpresaTeste());
  await prisma.canal.update({ where: { id: canalId }, data: { provedor: 'WHATSAPP_QRCODE', credenciais: {} } });
});

afterEach(() => {
  encerrarSessoesEmMemoria();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function conectado() {
  await conectar(canalId);
  const sock = sockets.at(-1)!;
  sock.user = { id: '5511999990000:3@s.whatsapp.net' };
  sock.emitir('connection.update', { connection: 'open' });
  await vi.waitFor(() => expect(estadoConexao(canalId).status).toBe('CONECTADO'));
  return sock;
}

describe('sessão do WhatsApp por QR Code', () => {
  test('mostra o QR Code até a leitura', async () => {
    await conectar(canalId);
    sockets[0].emitir('connection.update', { qr: 'codigo-qr' });
    await vi.waitFor(() => expect(estadoConexao(canalId)).toEqual({ status: 'AGUARDANDO_QR', qr: 'codigo-qr' }));
  });

  test('conectado: guarda o número e marca o canal', async () => {
    await conectado();
    expect(estadoConexao(canalId)).toEqual({ status: 'CONECTADO', numero: '5511999990000' });
    await vi.waitFor(async () => expect((await prisma.canal.findUniqueOrThrow({ where: { id: canalId } })).status).toBe('CONECTADO'));
  });

  test('conectar de novo reaproveita a sessão aberta', async () => {
    await conectar(canalId);
    await conectar(canalId);
    expect(fabrica).toHaveBeenCalledTimes(1);
  });

  test('mensagem de número ativado entra no atendimento', async () => {
    const sock = await conectado();
    await autorizarNumero(empresaId, INSTALADOR);
    sock.emitir('messages.upsert', {
      type: 'notify',
      messages: [{ key: { id: 'IN1', remoteJid: `${INSTALADOR}@s.whatsapp.net`, fromMe: false }, message: { conversation: 'oi' }, pushName: 'João' }],
    });
    await vi.waitFor(async () => expect(await prisma.conversa.count({ where: { status: 'FILA' } })).toBe(1));
    expect(await prisma.mensagem.count({ where: { externoId: 'IN1', direcao: 'ENTRADA' } })).toBe(1);
  });

  test('histórico sincronizado (append) não é tratado como mensagem nova', async () => {
    const sock = await conectado();
    await autorizarNumero(empresaId, INSTALADOR);
    sock.emitir('messages.upsert', {
      type: 'append',
      messages: [{ key: { id: 'OLD', remoteJid: `${INSTALADOR}@s.whatsapp.net`, fromMe: false }, message: { conversation: 'antiga' } }],
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(await prisma.mensagem.count()).toBe(0);
  });

  test('canal que deixou de ser QR Code: ignora as mensagens do socket ainda aberto', async () => {
    const sock = await conectado();
    const fetchFalso = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: 'W1' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchFalso);
    await prisma.canal.update({ where: { id: canalId }, data: { provedor: 'DIALOG360', credenciais: { apiKey: cifrar('k') } } });
    // amigo do dono do celular de testes, sem cadastro
    sock.emitir('messages.upsert', {
      type: 'notify',
      messages: [{ key: { id: 'AMIGO1', remoteJid: '5511977776666@s.whatsapp.net', fromMe: false }, message: { conversation: 'oi' } }],
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(await prisma.eventoBot.count()).toBe(0);
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  test('deslogado pelo celular: apaga a sessão salva e fica desconectado', async () => {
    const sock = await conectado();
    sock.emitir('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
    await vi.waitFor(() => expect(estadoConexao(canalId).status).toBe('DESCONECTADO'));
    expect(existsSync(pastaDoCanal(canalId))).toBe(false);
    expect(fabrica).toHaveBeenCalledTimes(1);
  });

  test('QR Code expirou sem leitura: para de gerar e pede para gerar de novo', async () => {
    await conectar(canalId);
    sockets[0].emitir('connection.update', { qr: 'codigo-qr' });
    await vi.waitFor(() => expect(estadoConexao(canalId).status).toBe('AGUARDANDO_QR'));
    sockets[0].emitir('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 408 } } } });
    await vi.waitFor(() => expect(estadoConexao(canalId)).toEqual({ status: 'DESCONECTADO', erro: MSG_QR_EXPIRADO }));
    await new Promise((r) => setTimeout(r, 100));
    expect(fabrica).toHaveBeenCalledTimes(1);
    await conectar(canalId);
    expect(fabrica).toHaveBeenCalledTimes(2);
  });

  test('queda de conexão: reconecta sozinho', async () => {    const sock = await conectado();
    sock.emitir('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 428 } } } });
    await vi.waitFor(() => expect(fabrica).toHaveBeenCalledTimes(2));
  });

  test('desconectar: sai do WhatsApp, apaga a sessão e não reconecta', async () => {
    const sock = await conectado();
    await desconectar(canalId);
    expect(sock.logout).toHaveBeenCalled();
    expect(existsSync(pastaDoCanal(canalId))).toBe(false);
    sock.emitir('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 428 } } } });
    await new Promise((r) => setTimeout(r, 100));
    expect(fabrica).toHaveBeenCalledTimes(1);
    expect(estadoConexao(canalId).status).toBe('DESCONECTADO');
  });

  test('a pasta da sessão não pôde ser apagada: desconecta mesmo assim e não mente o status', async () => {
    await conectado();
    const apagarPasta = vi.fn().mockRejectedValue(new Error('ENOTEMPTY'));
    configurarSessoes({ apagarPasta });
    await desconectar(canalId);
    expect(apagarPasta).toHaveBeenCalled();
    expect(estadoConexao(canalId).status).toBe('DESCONECTADO');
    expect((await prisma.canal.findUniqueOrThrow({ where: { id: canalId } })).status).toBe('DESCONECTADO');
  });

  test('restos de uma sessão sem credencial são apagados antes de conectar de novo', async () => {
    const resto = path.join(pastaDoCanal(canalId), 'message-antiga.json');
    mkdirSync(pastaDoCanal(canalId), { recursive: true });
    writeFileSync(resto, '{}');
    await conectar(canalId);
    expect(existsSync(resto)).toBe(false);
  });

  test('sessão com credencial é mantida ao conectar', async () => {
    const credencial = path.join(pastaDoCanal(canalId), 'creds.json');
    mkdirSync(pastaDoCanal(canalId), { recursive: true });
    writeFileSync(credencial, '{}');
    await conectar(canalId);
    expect(existsSync(credencial)).toBe(true);
  });

  test('status de entrega atualiza a mensagem enviada', async () => {
    const sock = await conectado();
    await autorizarNumero(empresaId, INSTALADOR);
    sock.emitir('messages.upsert', {
      type: 'notify',
      messages: [{ key: { id: 'IN1', remoteJid: `${INSTALADOR}@s.whatsapp.net` }, message: { conversation: 'oi' } }],
    });
    await vi.waitFor(async () => expect(await prisma.conversa.count()).toBe(1));
    const conversa = await prisma.conversa.findFirstOrThrow();
    await enfileirar({ conversaId: conversa.id, origem: 'BOT', conteudo: { tipo: 'texto', texto: 'olá' } });
    await processarFila();
    sock.emitir('messages.update', [{ key: { id: 'OUT1', fromMe: true }, update: { status: 3 } }]);
    await vi.waitFor(async () => expect((await prisma.mensagem.findFirstOrThrow({ where: { externoId: 'OUT1' } })).status).toBe('ENTREGUE'));
  });
});

describe('envio pelo WhatsApp conectado por QR Code', () => {
  async function conversaComMensagem() {
    await autorizarNumero(empresaId, INSTALADOR);
    const contato = await prisma.contato.create({ data: { empresaId, nome: 'João', telefone: INSTALADOR } });
    const conversa = await prisma.conversa.create({ data: { empresaId, canalId, contatoId: contato.id, protocolo: 'P-QR-1', status: 'ATIVO' } });
    await prisma.mensagem.create({ data: { conversaId: conversa.id, direcao: 'ENTRADA', origem: 'CONTATO', texto: 'oi', status: 'RECEBIDA' } });
    const { id } = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto: 'Olá, João' } });
    return id;
  }

  test('conectado: envia pelo socket e grava o id da mensagem', async () => {
    const sock = await conectado();
    const id = await conversaComMensagem();
    await processarFila();
    expect(sock.enviados).toEqual([{ jid: `${INSTALADOR}@s.whatsapp.net`, texto: 'Olá, João' }]);
    expect(await prisma.mensagem.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'ENVIADA', externoId: 'OUT1' });
  });

  test('desconectado: fica pendente para tentar de novo', async () => {
    const id = await conversaComMensagem();
    await processarFila();
    const m = await prisma.mensagem.findUniqueOrThrow({ where: { id } });
    expect(m).toMatchObject({ status: 'PENDENTE', erro: MSG_QRCODE_DESCONECTADO });
    expect(m.proximaTentativaEm).not.toBeNull();
  });

  test('falha no socket durante o envio: fica pendente', async () => {
    const sock = await conectado();
    sock.falharEnvio = true;
    const id = await conversaComMensagem();
    await processarFila();
    expect(await prisma.mensagem.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'PENDENTE' });
  });

  test('QR Code desligado no .env: não envia', async () => {
    await conectado();
    const id = await conversaComMensagem();
    vi.stubEnv('WHATSAPP_QRCODE', '');
    await processarFila();
    expect(await prisma.mensagem.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'ERRO', erro: MSG_QRCODE_DESLIGADO });
  });
});

describe('rota da conexão por QR Code', () => {
  let token: string;
  beforeEach(async () => {
    ({ token } = await sessaoAdmin(empresaId));
  });
  const chamar = (metodo: string, query: Record<string, string> = {}) =>
    chamarRota(handlerQrcode, { metodo, token, query: { id: String(canalId), ...query } });

  test('conectar mostra o QR Code como imagem', async () => {
    expect((await chamar('POST', { acao: 'conectar' })).status).toBe(200);
    sockets[0].emitir('connection.update', { qr: 'codigo-qr' });
    await vi.waitFor(() => expect(estadoConexao(canalId).status).toBe('AGUARDANDO_QR'));
    const r = await chamar('GET');
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({ status: 'AGUARDANDO_QR', numero: null, divergente: false });
    expect((r.corpo as { qr: string }).qr).toMatch(/^data:image\/png;base64,/);
  });

  test('avisa quando o número conectado não é o cadastrado', async () => {
    await conectado();
    const r = await chamar('GET');
    expect(r.corpo).toMatchObject({ status: 'CONECTADO', numero: '5511999990000', qr: null, divergente: true });
  });

  test('a lista de canais mostra a conexão de verdade, não a última gravada', async () => {
    await prisma.canal.update({ where: { id: canalId }, data: { status: 'CONECTADO' } });
    const r = await chamarRota(handlerCanais, { metodo: 'GET', token });
    expect(r.corpo).toMatchObject([{ id: canalId, status: 'DESCONECTADO' }]);
    await conectado();
    expect((await chamarRota(handlerCanais, { metodo: 'GET', token })).corpo).toMatchObject([{ status: 'CONECTADO' }]);
  });

  test('desconectar pela rota encerra a sessão', async () => {
    const sock = await conectado();
    const r = await chamar('POST', { acao: 'desconectar' });
    expect(r.corpo).toMatchObject({ status: 'DESCONECTADO' });
    expect(sock.logout).toHaveBeenCalled();
  });

  test('canal trocado para a 360dialog no formulário: sai do WhatsApp comum antes', async () => {
    const sock = await conectado();
    const r = await chamarRota(handlerCanal, {
      metodo: 'PUT',
      token,
      query: { id: String(canalId) },
      corpo: { provedor: 'DIALOG360', credenciais: { apiKey: 'chave' } },
    });
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({ provedor: 'DIALOG360', status: 'PENDENTE' });
    expect(sock.logout).toHaveBeenCalled();
    expect(estadoConexao(canalId).status).toBe('DESCONECTADO');
    expect(existsSync(pastaDoCanal(canalId))).toBe(false);
  });

  test('canal QR Code desativado: sai do WhatsApp comum', async () => {
    const sock = await conectado();
    const r = await chamarRota(handlerCanal, { metodo: 'PUT', token, query: { id: String(canalId) }, corpo: { ativo: false } });
    expect(r.status).toBe(200);
    expect(sock.logout).toHaveBeenCalled();
    expect(estadoConexao(canalId).status).toBe('DESCONECTADO');
  });

  test('canal da 360dialog não usa QR Code', async () => {
    await prisma.canal.update({ where: { id: canalId }, data: { provedor: 'DIALOG360' } });
    const r = await chamar('POST', { acao: 'conectar' });
    expect(r).toEqual({ status: 400, corpo: { erro: 'Este canal não usa QR Code.' } });
  });

  test('desligado no .env: recusa', async () => {
    vi.stubEnv('WHATSAPP_QRCODE', '');
    const r = await chamar('POST', { acao: 'conectar' });
    expect(r).toEqual({ status: 400, corpo: { erro: MSG_QRCODE_DESLIGADO } });
  });
});
