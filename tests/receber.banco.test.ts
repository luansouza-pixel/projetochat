import { existsSync, mkdtempSync, readdirSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { lerArquivo } from '../lib/arquivos/armazenamento';
import { hashCodigo } from '../lib/acesso/codigo';
import { TEXTOS_ACESSO } from '../lib/acesso/textos';
import { cifrar } from '../lib/cripto';
import { prisma } from '../lib/prisma';
import { chaveTelefone } from '../lib/telefone';
import { opcoesFila, processarFila } from '../lib/whatsapp/fila';
import type { ProvedorWhatsApp } from '../lib/whatsapp/provedor';
import { aplicarStatus, receberMensagem } from '../lib/whatsapp/receber';
import { textoDaSaida, type ConteudoSaida, type MensagemEntrada, type MidiaEntrada } from '../lib/whatsapp/tipos';
import handlerRegistrarWebhook from '../pages/api/canais/[id]/webhook';
import handlerWebhook from '../pages/api/webhooks/whatsapp/[token]';
import { chamarRota, criarEmpresaTeste, limparBanco, SEGREDO_WEBHOOK_TESTE, sessaoAdmin } from './banco';

opcoesFila.processarAoEnfileirar = false;

const agora = new Date('2026-12-12T12:00:00Z');
const CADASTRADO = '5511988887777';
const COMO_WHATSAPP_ENTREGA = '551188887777'; // sem o nono dígito

let seq = 0;
function msg(de: string, texto: string | undefined, extra: Partial<MensagemEntrada> = {}): MensagemEntrada {
  return { wamid: `wamid.in.${++seq}`, de, tipo: 'texto', texto, recebidaEm: agora, ...extra };
}

function provedorFalso() {
  const envios: { para: string; conteudo: ConteudoSaida }[] = [];
  const provedor: ProvedorWhatsApp = {
    baixarMidia: async () => { throw new Error('não usado neste teste'); },
    async enviar(para, conteudo) {
      envios.push({ para, conteudo });
      return { wamid: `wamid.out.${envios.length}` };
    },
  };
  return { envios, provedor };
}

async function cadastrar(empresaId: number, opcoes: { codigo?: string; ativo?: boolean; ativadoEm?: Date | null } = {}) {
  const autorizado = await prisma.numeroAutorizado.create({
    data: {
      empresaId,
      telefone: CADASTRADO,
      telefoneChave: chaveTelefone(CADASTRADO),
      nome: 'Instalador Teste',
      ativo: opcoes.ativo ?? true,
      ativadoEm: opcoes.ativadoEm ?? null,
    },
  });
  if (opcoes.codigo) {
    await prisma.numeroAutorizado.update({
      where: { id: autorizado.id },
      data: { codigoHash: hashCodigo(opcoes.codigo, autorizado.id), codigoExpiraEm: new Date(agora.getTime() + 86400000) },
    });
  }
  return autorizado;
}

async function setup(opcoes: { exigirCodigoAtivacao?: boolean } = {}) {
  const ids = await criarEmpresaTeste(opcoes);
  const canal = await prisma.canal.findUniqueOrThrow({ where: { id: ids.canalId } });
  return { ...ids, canal };
}

const saidasPendentes = () =>
  prisma.mensagem.findMany({ where: { direcao: 'SAIDA', status: 'PENDENTE' }, orderBy: { id: 'asc' }, select: { texto: true, origem: true } });

beforeEach(limparBanco);

describe('número não cadastrado', () => {
  test('recebe a recusa direto, sem criar contato, e não é avisado de novo no mesmo dia', async () => {
    const { canal, empresaId } = await setup();
    const { envios, provedor } = provedorFalso();

    await receberMensagem(canal, msg('5521977776666', 'oi'), agora, provedor);
    expect(envios).toEqual([{ para: '5521977776666', conteudo: { tipo: 'texto', texto: TEXTOS_ACESSO.negado } }]);
    expect(await prisma.contato.count()).toBe(0);
    expect(await prisma.conversa.count()).toBe(0);
    expect(await prisma.eventoBot.count({ where: { empresaId, tipo: 'ACESSO_NEGADO' } })).toBe(1);

    await receberMensagem(canal, msg('5521977776666', 'alô?'), new Date(agora.getTime() + 3600000), provedor);
    expect(envios).toHaveLength(1);
    expect(await prisma.eventoBot.count({ where: { empresaId, tipo: 'ACESSO_NEGADO_REPETIDO' } })).toBe(1);

    // no dia seguinte recebe a recusa de novo
    await receberMensagem(canal, msg('5521977776666', 'e agora?'), new Date(agora.getTime() + 25 * 3600000), provedor);
    expect(envios).toHaveLength(2);
  });

  test('reenvio do mesmo evento pelo provedor não gera nova recusa nem novo evento', async () => {
    const { canal, empresaId } = await setup();
    const { envios, provedor } = provedorFalso();
    const repetida = msg('5521977776666', 'oi');
    await receberMensagem(canal, repetida, agora, provedor);
    await receberMensagem(canal, repetida, agora, provedor);
    expect(envios).toHaveLength(1);
    expect(await prisma.eventoBot.count({ where: { empresaId } })).toBe(1);
  });

  test('número desativado também é recusado', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativo: false, ativadoEm: agora });
    const { envios, provedor } = provedorFalso();
    await receberMensagem(canal, msg(CADASTRADO, 'oi'), agora, provedor);
    expect(textoDaSaida(envios[0].conteudo)).toBe(TEXTOS_ACESSO.negado);
    expect(await prisma.conversa.count()).toBe(0);
  });

  test('cadastro de outra empresa não libera', async () => {
    const { canal } = await setup();
    const outra = await criarEmpresaTeste();
    await cadastrar(outra.empresaId, { ativadoEm: agora });
    const { envios, provedor } = provedorFalso();
    await receberMensagem(canal, msg(CADASTRADO, 'oi'), agora, provedor);
    expect(textoDaSaida(envios[0].conteudo)).toBe(TEXTOS_ACESSO.negado);
  });
});

describe('número autorizado', () => {
  test('ativa com o código mesmo chegando sem o nono dígito e cai na fila de Vendas', async () => {
    const { canal, empresaId, departamentoId } = await setup();
    const autorizado = await cadastrar(empresaId, { codigo: '123456' });
    const { provedor } = provedorFalso();

    await receberMensagem(canal, msg(COMO_WHATSAPP_ENTREGA, '123456'), agora, provedor);

    const depois = await prisma.numeroAutorizado.findUniqueOrThrow({ where: { id: autorizado.id } });
    expect(depois.ativadoEm).not.toBeNull();
    expect(depois.codigoHash).toBeNull();

    const conversa = await prisma.conversa.findFirstOrThrow({ include: { contato: true } });
    expect(conversa.status).toBe('FILA');
    expect(conversa.departamentoId).toBe(departamentoId);
    expect(conversa.contato.nome).toBe('Instalador Teste');
    expect(conversa.contato.telefone).toBe(COMO_WHATSAPP_ENTREGA);

    expect(await saidasPendentes()).toEqual([{ texto: TEXTOS_ACESSO.ativado, origem: 'BOT' }]);
    expect(await prisma.eventoBot.count({ where: { tipo: 'ACESSO_ATIVADO' } })).toBe(1);
  });

  test('a mensagem de entrada fica gravada no histórico', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { codigo: '123456' });
    await receberMensagem(canal, msg(CADASTRADO, 'oi'), agora, provedorFalso().provedor);
    const entrada = await prisma.mensagem.findFirstOrThrow({ where: { direcao: 'ENTRADA' } });
    expect(entrada).toMatchObject({ origem: 'CONTATO', status: 'RECEBIDA', texto: 'oi' });
    const conversa = await prisma.conversa.findFirstOrThrow();
    expect(conversa).toMatchObject({ status: 'BOT', naoLidas: 1 });
  });

  test('o mesmo wamid entregue duas vezes conta uma tentativa só', async () => {
    const { canal, empresaId } = await setup();
    const autorizado = await cadastrar(empresaId, { codigo: '123456' });
    const repetida = msg(CADASTRADO, '999999');
    await receberMensagem(canal, repetida, agora, provedorFalso().provedor);
    await receberMensagem(canal, repetida, agora, provedorFalso().provedor);

    expect(await prisma.mensagem.count({ where: { direcao: 'ENTRADA' } })).toBe(1);
    expect((await prisma.numeroAutorizado.findUniqueOrThrow({ where: { id: autorizado.id } })).tentativasCodigo).toBe(1);
    expect(await saidasPendentes()).toEqual([{ texto: 'Código incorreto. Você ainda tem 4 tentativa(s).', origem: 'BOT' }]);
  });

  test('áudio antes de ativar recebe o pedido de código e continua no bot', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { codigo: '123456' });
    await receberMensagem(canal, msg(CADASTRADO, '[áudio]', { tipo: 'midia' }), agora, provedorFalso().provedor);
    expect(await saidasPendentes()).toEqual([{ texto: TEXTOS_ACESSO.pedirCodigo, origem: 'BOT' }]);
    expect((await prisma.conversa.findFirstOrThrow()).status).toBe('BOT');
  });

  test('sem exigência de código, a primeira mensagem já vai para a fila', async () => {
    const { canal, empresaId } = await setup({ exigirCodigoAtivacao: false });
    await cadastrar(empresaId);
    await receberMensagem(canal, msg(CADASTRADO, 'oi'), agora, provedorFalso().provedor);
    expect((await prisma.conversa.findFirstOrThrow()).status).toBe('FILA');
    expect(await saidasPendentes()).toEqual([]);
  });

  test('já ativado reaproveita a conversa aberta', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativadoEm: agora });
    await receberMensagem(canal, msg(CADASTRADO, 'oi'), agora, provedorFalso().provedor);
    await receberMensagem(canal, msg(CADASTRADO, 'tudo bem?'), agora, provedorFalso().provedor);
    expect(await prisma.conversa.count()).toBe(1);
    expect((await prisma.conversa.findFirstOrThrow()).naoLidas).toBe(2);
  });

  test('o pedido de código sai pela fila mesmo antes da ativação', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { codigo: '123456' });
    await receberMensagem(canal, msg(CADASTRADO, 'oi'), agora, provedorFalso().provedor);
    const { envios, provedor } = provedorFalso();
    await processarFila(agora, () => provedor);
    expect(envios.map((e) => textoDaSaida(e.conteudo))).toEqual([TEXTOS_ACESSO.pedirCodigo]);
  });
});

describe('mensagens simultâneas do mesmo número', () => {
  test('fotos enviadas juntas abrem uma conversa só', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativadoEm: agora });
    const { provedor } = provedorFalso();
    await Promise.all([1, 2, 3].map(() => receberMensagem(canal, msg(CADASTRADO, '[imagem]', { tipo: 'midia' }), agora, provedor)));
    expect(await prisma.conversa.count()).toBe(1);
    expect(await prisma.mensagem.count({ where: { direcao: 'ENTRADA' } })).toBe(3);
  });

  test('códigos errados em rajada contam no máximo 5 tentativas', async () => {
    const { canal, empresaId } = await setup();
    const autorizado = await cadastrar(empresaId, { codigo: '123456' });
    const { provedor } = provedorFalso();
    await Promise.all(Array.from({ length: 8 }, () => receberMensagem(canal, msg(CADASTRADO, '999999'), agora, provedor)));
    expect((await prisma.numeroAutorizado.findUniqueOrThrow({ where: { id: autorizado.id } })).tentativasCodigo).toBe(5);
    const textos = (await saidasPendentes()).map((s) => s.texto ?? '');
    expect(textos.filter((t) => t.startsWith('Código incorreto'))).toHaveLength(4);
  });
});

describe('aplicarStatus', () => {
  async function saidaEnviada(status: 'ENVIADA' | 'LIDA') {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativadoEm: agora });
    await receberMensagem(canal, msg(CADASTRADO, 'oi'), agora, provedorFalso().provedor);
    const conversa = await prisma.conversa.findFirstOrThrow();
    return prisma.mensagem.create({
      data: { conversaId: conversa.id, direcao: 'SAIDA', origem: 'OPERADOR', texto: 'x', status, externoId: 'wamid.s1' },
    });
  }

  test('entregue avança o status', async () => {
    const m = await saidaEnviada('ENVIADA');
    await aplicarStatus({ wamid: 'wamid.s1', status: 'ENTREGUE' });
    expect((await prisma.mensagem.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('ENTREGUE');
  });

  test('entregue depois de lida não rebaixa', async () => {
    const m = await saidaEnviada('LIDA');
    await aplicarStatus({ wamid: 'wamid.s1', status: 'ENTREGUE' });
    expect((await prisma.mensagem.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('LIDA');
  });

  test('falha grava o erro', async () => {
    const m = await saidaEnviada('ENVIADA');
    await aplicarStatus({ wamid: 'wamid.s1', status: 'ERRO', erro: 'Re-engagement message' });
    expect(await prisma.mensagem.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ status: 'ERRO', erro: 'Re-engagement message' });
  });

  test('wamid desconhecido é ignorado', async () => {
    await expect(aplicarStatus({ wamid: 'nao-existe', status: 'LIDA' })).resolves.toBeUndefined();
  });
});

describe('rota do webhook', () => {
  const chamar = (metodo: string, token: string, corpo: unknown = {}, segredo?: string) =>
    chamarRota(handlerWebhook, { metodo, query: { token }, corpo, headers: segredo === undefined ? {} : { 'x-futurechat-segredo': segredo } });

  const corpoComMensagem = (de: string, texto: string) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              contacts: [{ profile: { name: 'Alguém' }, wa_id: de }],
              messages: [{ from: de, id: `wamid.rota.${++seq}`, timestamp: '1765540800', type: 'text', text: { body: texto } }],
            },
          },
        ],
      },
    ],
  });

  test('token inexistente responde 404', async () => {
    expect((await chamar('POST', 'nao-existe', {}, SEGREDO_WEBHOOK_TESTE)).status).toBe(404);
  });

  test('GET responde 405', async () => {
    expect((await chamar('GET', 'qualquer')).status).toBe(405);
  });

  test('sem o cabeçalho secreto responde 401 e não grava nada', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativadoEm: agora });
    expect((await chamar('POST', canal.webhookToken, corpoComMensagem(CADASTRADO, 'oi'))).status).toBe(401);
    expect(await prisma.mensagem.count()).toBe(0);
  });

  test('com o segredo errado responde 401', async () => {
    const { canal } = await setup();
    expect((await chamar('POST', canal.webhookToken, {}, 'chute')).status).toBe(401);
  });

  test('com o segredo certo grava a mensagem e responde 200', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativadoEm: agora });
    expect((await chamar('POST', canal.webhookToken, corpoComMensagem(CADASTRADO, 'oi'), SEGREDO_WEBHOOK_TESTE)).status).toBe(200);
    expect(await prisma.mensagem.count({ where: { direcao: 'ENTRADA' } })).toBe(1);
  });
});

describe('registro do webhook na 360dialog', () => {
  test('gera o segredo, manda no cadastro do webhook e o webhook passa a aceitar só com ele', async () => {
    const { empresaId, canalId } = await criarEmpresaTeste();
    await prisma.canal.update({ where: { id: canalId }, data: { credenciais: { apiKey: cifrar('chave-360') } } });
    const { token } = await sessaoAdmin(empresaId);
    const chamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      chamadas.push({ url, init });
      return new Response('{}', { status: 200 });
    });
    process.env.URL_PUBLICA = 'https://painel.exemplo.com.br/';
    try {
      const r = await chamarRota(handlerRegistrarWebhook, { metodo: 'POST', query: { id: String(canalId) }, token });
      expect(r.status).toBe(200);
    } finally {
      vi.unstubAllGlobals();
      delete process.env.URL_PUBLICA;
    }

    const canal = await prisma.canal.findUniqueOrThrow({ where: { id: canalId } });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toBe('https://waba-v2.360dialog.io/v1/configs/webhook');
    expect((chamadas[0].init.headers as Record<string, string>)['D360-API-KEY']).toBe('chave-360');
    const corpo = JSON.parse(String(chamadas[0].init.body)) as { url: string; headers: Record<string, string> };
    expect(corpo.url).toBe(`https://painel.exemplo.com.br/api/webhooks/whatsapp/${canal.webhookToken}`);
    const segredo = corpo.headers['X-FutureChat-Segredo'];
    expect(segredo).toMatch(/^[0-9a-f]{48}$/);
    expect(JSON.stringify(canal.credenciais)).not.toContain(segredo); // guardado cifrado

    const webhook = await chamarRota(handlerWebhook, {
      metodo: 'POST',
      query: { token: canal.webhookToken },
      corpo: {},
      headers: { 'x-futurechat-segredo': segredo },
    });
    expect(webhook.status).toBe(200);
  });
});

describe('canal por QR Code (WhatsApp comum de teste)', () => {
  async function setupQr() {
    const ids = await setup();
    const canal = await prisma.canal.update({ where: { id: ids.canalId }, data: { provedor: 'WHATSAPP_QRCODE' } });
    return { ...ids, canal };
  }

  test('número não cadastrado é ignorado em silêncio: nada gravado, nada enviado', async () => {
    const { canal } = await setupQr();
    const { envios, provedor } = provedorFalso();
    await receberMensagem(canal, msg('5521911112222', 'oi, tudo bem?'), agora, provedor);
    expect(envios).toHaveLength(0);
    expect(await prisma.eventoBot.count()).toBe(0);
    expect(await prisma.contato.count()).toBe(0);
    expect(await prisma.mensagem.count()).toBe(0);
  });

  test('número desativado também é ignorado em silêncio', async () => {
    const { canal, empresaId } = await setupQr();
    await cadastrar(empresaId, { ativo: false, ativadoEm: agora });
    const { envios, provedor } = provedorFalso();
    await receberMensagem(canal, msg(COMO_WHATSAPP_ENTREGA, 'oi'), agora, provedor);
    expect(envios).toHaveLength(0);
    expect(await prisma.eventoBot.count()).toBe(0);
    expect(await prisma.contato.count()).toBe(0);
  });

  test('número ativado abre conversa como no canal oficial', async () => {
    const { canal, empresaId } = await setupQr();
    await cadastrar(empresaId, { ativadoEm: agora });
    await receberMensagem(canal, msg(COMO_WHATSAPP_ENTREGA, 'oi'), agora, provedorFalso().provedor);
    const conversa = await prisma.conversa.findFirstOrThrow();
    expect(conversa.status).toBe('FILA');
  });
});

describe('mídia e localização recebidas', () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
  let pasta: string;

  beforeEach(() => {
    pasta = mkdtempSync(path.join(tmpdir(), 'arquivos-'));
    process.env.PASTA_ARQUIVOS = pasta;
  });

  /** Provedor que conta os downloads; `falhar` simula a 360dialog fora do ar */
  function provedorComMidia(falhar = false) {
    const baixadas: MidiaEntrada[] = [];
    const provedor: ProvedorWhatsApp = {
      async enviar() {
        return { wamid: `wamid.out.${Math.random()}` };
      },
      async baixarMidia(midia) {
        baixadas.push(midia);
        if (falhar) throw new Error('fora do ar');
        return { dados: jpg, mime: 'image/jpeg' };
      },
    };
    return { baixadas, provedor };
  }

  const foto = (de: string, wamid?: string) =>
    msg(de, 'peça', { tipo: 'midia', midia: { tipo: 'imagem', id: 'MID1', mime: 'image/jpeg' }, ...(wamid ? { wamid } : {}) });
  const arquivosNoDisco = () => (existsSync(pasta) ? readdirSync(pasta, { recursive: true }).length : 0);

  test('autorizado: baixa, guarda e liga o arquivo à mensagem', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativadoEm: agora });
    const { baixadas, provedor } = provedorComMidia();
    await receberMensagem(canal, foto(CADASTRADO), agora, provedor);

    expect(baixadas).toHaveLength(1);
    const m = await prisma.mensagem.findFirstOrThrow({ where: { direcao: 'ENTRADA' }, include: { arquivo: true } });
    expect(m).toMatchObject({ tipo: 'imagem', texto: 'peça' });
    expect(m.arquivo).toMatchObject({ empresaId, mime: 'image/jpeg', nome: 'imagem.jpg', enviadoPorId: null });
    expect((await lerArquivo(m.arquivo!)).equals(jpg)).toBe(true);
  });

  test('não autorizado na 360dialog: recusa como sempre, nada é baixado nem guardado', async () => {
    const { canal } = await setup();
    const { baixadas, provedor } = provedorComMidia();
    await receberMensagem(canal, foto('5521977776666'), agora, provedor);
    expect(baixadas).toHaveLength(0);
    expect(await prisma.arquivo.count()).toBe(0);
    expect(arquivosNoDisco()).toBe(0);
  });

  test('não cadastrado no canal QR: nada baixado, nada gravado', async () => {
    const { canal } = await setup();
    const qr = await prisma.canal.update({ where: { id: canal.id }, data: { provedor: 'WHATSAPP_QRCODE' } });
    const { baixadas, provedor } = provedorComMidia();
    await receberMensagem(qr, foto('5521977776666'), agora, provedor);
    expect(baixadas).toHaveLength(0);
    expect(await prisma.mensagem.count()).toBe(0);
    expect(await prisma.arquivo.count()).toBe(0);
    expect(arquivosNoDisco()).toBe(0);
  });

  test('download falhou: mensagem fica com o marcador, sem arquivo, e o atendimento segue', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativadoEm: agora });
    const { provedor } = provedorComMidia(true);
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await receberMensagem(canal, msg(CADASTRADO, '[imagem]', { tipo: 'midia', midia: { tipo: 'imagem', id: 'X' } }), agora, provedor);
    erro.mockRestore();
    const m = await prisma.mensagem.findFirstOrThrow({ where: { direcao: 'ENTRADA' } });
    expect(m).toMatchObject({ tipo: 'imagem', texto: '[imagem]', arquivoId: null });
    expect(await prisma.conversa.count()).toBe(1);
    expect(await prisma.arquivo.count()).toBe(0);
  });

  test('localização: grava tipo, texto de resumo e coordenadas', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativadoEm: agora });
    const { provedor } = provedorComMidia();
    await receberMensagem(canal, msg(CADASTRADO, undefined, { tipo: 'localizacao', localizacao: { latitude: -23.5, longitude: -46.6, nome: 'Obra' } }), agora, provedor);
    const m = await prisma.mensagem.findFirstOrThrow({ where: { direcao: 'ENTRADA' } });
    expect(m).toMatchObject({ tipo: 'localizacao', texto: '[localização] Obra' });
    expect(m.conteudo).toEqual({ tipo: 'localizacao', localizacao: { latitude: -23.5, longitude: -46.6, nome: 'Obra' } });
  });

  test('mesmo evento duas vezes: um só download', async () => {
    const { canal, empresaId } = await setup();
    await cadastrar(empresaId, { ativadoEm: agora });
    const { baixadas, provedor } = provedorComMidia();
    await receberMensagem(canal, foto(CADASTRADO, 'wamid.repetido'), agora, provedor);
    await receberMensagem(canal, foto(CADASTRADO, 'wamid.repetido'), agora, provedor);
    expect(baixadas).toHaveLength(1);
    expect(await prisma.arquivo.count()).toBe(1);
  });
});
