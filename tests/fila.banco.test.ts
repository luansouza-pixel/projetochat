import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MSG_AGUARDANDO_CODIGO, MSG_SEM_CADASTRO } from '../lib/acesso/verificar';
import { prisma } from '../lib/prisma';
import { enfileirar, MSG_ANTERIOR_A_INTEGRACAO, MSG_FORA_DA_JANELA, opcoesFila, processarFila } from '../lib/whatsapp/fila';
import { ErroEnvio, type AnexoSaida, type ProvedorWhatsApp } from '../lib/whatsapp/provedor';
import { caminhoAbsoluto, salvarArquivo } from '../lib/arquivos/armazenamento';
import { mkdirSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { textoDaSaida, type ConteudoSaida } from '../lib/whatsapp/tipos';
import { autorizarNumero, criarEmpresaTeste, limparBanco } from './banco';

opcoesFila.processarAoEnfileirar = false;

const agora = new Date('2026-12-12T12:00:00Z');
const horasAtras = (h: number) => new Date(agora.getTime() - h * 3600000);

type Envio = { para: string; conteudo: ConteudoSaida; anexo?: AnexoSaida };

function provedorFalso(comportamento?: () => Promise<void>) {
  const envios: Envio[] = [];
  let seq = 0;
  const provedor: ProvedorWhatsApp = {
    baixarMidia: async () => { throw new Error('não usado neste teste'); },
    async enviar(para, conteudo, anexo) {
      if (comportamento) await comportamento();
      envios.push({ para, conteudo, ...(anexo ? { anexo } : {}) });
      return { wamid: `wamid.saida.${++seq}` };
    },
  };
  return { envios, provedorPara: () => provedor };
}

type Acesso = 'ativado' | 'aguardando' | 'desativado' | 'nenhum';

/** Conversa com um contato; por padrão o número é cadastrado e já ativado. */
async function conversaCom(ultimaEntradaHa: number | null, opcoes: { acesso?: Acesso; exigirCodigoAtivacao?: boolean } = {}) {
  const { empresaId, canalId } = await criarEmpresaTeste({ exigirCodigoAtivacao: opcoes.exigirCodigoAtivacao });
  const acesso = opcoes.acesso ?? 'ativado';
  if (acesso !== 'nenhum') await autorizarNumero(empresaId, '5511988887777', acesso);
  const contato = await prisma.contato.create({ data: { empresaId, nome: 'João', telefone: '5511988887777' } });
  const conversa = await prisma.conversa.create({
    data: { empresaId, canalId, contatoId: contato.id, protocolo: `P-${Math.random()}`, status: 'ATIVO' },
  });
  if (ultimaEntradaHa !== null) {
    await prisma.mensagem.create({
      data: { conversaId: conversa.id, direcao: 'ENTRADA', origem: 'CONTATO', texto: 'oi', status: 'RECEBIDA', criadoEm: horasAtras(ultimaEntradaHa) },
    });
  }
  return conversa;
}

beforeEach(limparBanco);

describe('processarFila', () => {
  test('envia mensagem pendente dentro da janela', async () => {
    const conversa = await conversaCom(1);
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto: 'Olá!' } });
    expect(msg.status).toBe('PENDENTE');

    const { envios, provedorPara } = provedorFalso();
    expect(await processarFila(agora, provedorPara)).toBe(1);

    expect(envios).toEqual([{ para: '5511988887777', conteudo: { tipo: 'texto', texto: 'Olá!' } }]);
    const depois = await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } });
    expect(depois.status).toBe('ENVIADA');
    expect(depois.externoId).toBe('wamid.saida.1');
  });

  test('enfileirar atualiza a última mensagem da conversa', async () => {
    const conversa = await conversaCom(1);
    await enfileirar({ conversaId: conversa.id, origem: 'BOT', conteudo: { tipo: 'texto', texto: 'Resposta do bot' } });
    const depois = await prisma.conversa.findUniqueOrThrow({ where: { id: conversa.id } });
    expect(depois.ultimaMensagem).toBe('Resposta do bot');
  });

  test('fora da janela de 24h vira ERRO sem chamar o provedor', async () => {
    const conversa = await conversaCom(25);
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto: 'oi' } });
    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);

    expect(envios).toHaveLength(0);
    const depois = await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } });
    expect(depois.status).toBe('ERRO');
    expect(depois.erro).toBe(MSG_FORA_DA_JANELA);
  });

  test('erro temporário reagenda com backoff', async () => {
    const conversa = await conversaCom(1);
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto: 'oi' } });
    const { provedorPara } = provedorFalso(async () => {
      throw new ErroEnvio('instável', 500, false);
    });
    await processarFila(agora, provedorPara);

    const depois = await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } });
    expect(depois.status).toBe('PENDENTE');
    expect(depois.tentativas).toBe(1);
    expect(depois.proximaTentativaEm?.getTime()).toBe(agora.getTime() + 30000);
    expect(depois.erro).toContain('instável');

    // antes do horário agendado, não tenta de novo
    const segundo = provedorFalso();
    expect(await processarFila(new Date(agora.getTime() + 10000), segundo.provedorPara)).toBe(0);
    expect(segundo.envios).toHaveLength(0);
  });

  test('erro definitivo vira ERRO na hora', async () => {
    const conversa = await conversaCom(1);
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto: 'oi' } });
    const { provedorPara } = provedorFalso(async () => {
      throw new ErroEnvio('número inválido', 400, true);
    });
    await processarFila(agora, provedorPara);
    const depois = await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } });
    expect(depois.status).toBe('ERRO');
    expect(depois.erro).toContain('número inválido');
  });

  test('na 5ª falha temporária desiste', async () => {
    const conversa = await conversaCom(1);
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto: 'oi' } });
    await prisma.mensagem.update({ where: { id: msg.id }, data: { tentativas: 5 } });
    const { provedorPara } = provedorFalso(async () => {
      throw new ErroEnvio('instável', 500, false);
    });
    await processarFila(agora, provedorPara);
    const depois = await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } });
    expect(depois.status).toBe('ERRO');
  });

  test('dois processadores ao mesmo tempo enviam uma vez só', async () => {
    const conversa = await conversaCom(1);
    await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto: 'oi' } });
    const { envios, provedorPara } = provedorFalso(() => new Promise((r) => setTimeout(r, 50)));
    await Promise.all([processarFila(agora, provedorPara), processarFila(agora, provedorPara)]);
    expect(envios).toHaveLength(1);
  });

  test('mensagem presa em ENVIANDO há mais de 5 min volta e é enviada', async () => {
    const conversa = await conversaCom(1);
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto: 'oi' } });
    await prisma.mensagem.update({ where: { id: msg.id }, data: { status: 'ENVIANDO', enviandoDesde: new Date(agora.getTime() - 6 * 60000) } });
    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);
    expect(envios).toHaveLength(1);
    expect((await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } })).status).toBe('ENVIADA');
  });

  test('mensagem em ENVIANDO há 1 min não é tocada', async () => {
    const conversa = await conversaCom(1);
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'texto', texto: 'oi' } });
    await prisma.mensagem.update({ where: { id: msg.id }, data: { status: 'ENVIANDO', enviandoDesde: new Date(agora.getTime() - 60000) } });
    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);
    expect(envios).toHaveLength(0);
  });

  test('notas internas nunca saem', async () => {
    const conversa = await conversaCom(1);
    await prisma.mensagem.create({
      data: { conversaId: conversa.id, direcao: 'SAIDA', origem: 'OPERADOR', texto: 'nota', interna: true, status: 'PENDENTE' },
    });
    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);
    expect(envios).toHaveLength(0);
  });

  test('mensagem gravada antes da integração (sem conteúdo) não é enviada', async () => {
    const conversa = await conversaCom(1);
    const antiga = await prisma.mensagem.create({
      data: { conversaId: conversa.id, direcao: 'SAIDA', origem: 'OPERADOR', texto: 'resposta antiga', status: 'PENDENTE' },
    });
    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);
    expect(envios).toHaveLength(0);
    expect(await prisma.mensagem.findUniqueOrThrow({ where: { id: antiga.id } })).toMatchObject({ status: 'ERRO', erro: MSG_ANTERIOR_A_INTEGRACAO });
  });
});

describe('só envia para número com acesso liberado', () => {
  async function enviarPara(acesso: Acesso, conteudo: ConteudoSaida, exigirCodigoAtivacao?: boolean) {
    const conversa = await conversaCom(1, { acesso, exigirCodigoAtivacao });
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo });
    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);
    return { envios, depois: await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } }) };
  }
  const preco: ConteudoSaida = { tipo: 'texto', texto: 'O cabo custa R$ 10,00' };

  test('número desativado: vira ERRO sem chamar o provedor', async () => {
    const { envios, depois } = await enviarPara('desativado', preco);
    expect(envios).toHaveLength(0);
    expect(depois).toMatchObject({ status: 'ERRO', erro: MSG_SEM_CADASTRO });
  });

  test('número não cadastrado: vira ERRO sem chamar o provedor', async () => {
    const { envios, depois } = await enviarPara('nenhum', preco);
    expect(envios).toHaveLength(0);
    expect(depois).toMatchObject({ status: 'ERRO', erro: MSG_SEM_CADASTRO });
  });

  test('cadastrado que ainda não ativou não recebe conteúdo', async () => {
    const { envios, depois } = await enviarPara('aguardando', preco);
    expect(envios).toHaveLength(0);
    expect(depois).toMatchObject({ status: 'ERRO', erro: MSG_AGUARDANDO_CODIGO });
  });

  test('textos do controle de acesso chegam a quem ainda não ativou', async () => {
    const { envios, depois } = await enviarPara('aguardando', { tipo: 'texto', texto: 'Envie o código', acesso: true });
    expect(envios).toHaveLength(1);
    expect(depois.status).toBe('ENVIADA');
  });

  test('sem exigência de código, o cadastrado ativo recebe mesmo sem ter ativado', async () => {
    const { envios } = await enviarPara('aguardando', preco, false);
    expect(envios).toHaveLength(1);
  });
});

describe('ordem das mensagens da conversa', () => {
  const texto = (t: string): ConteudoSaida => ({ tipo: 'texto', texto: t });

  test('falha temporária na primeira segura a segunda', async () => {
    const conversa = await conversaCom(1);
    await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: texto('primeira') });
    const segunda = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: texto('segunda') });
    const envios: string[] = [];
    const provedorPara = (): ProvedorWhatsApp => ({
      baixarMidia: async () => { throw new Error('não usado neste teste'); },
      async enviar(_para, conteudo) {
        if (textoDaSaida(conteudo) === 'primeira') throw new ErroEnvio('instável', 500, false);
        envios.push(textoDaSaida(conteudo));
        return { wamid: `w-${textoDaSaida(conteudo)}` };
      },
    });
    await processarFila(agora, provedorPara);
    expect(envios).toEqual([]);
    expect((await prisma.mensagem.findUniqueOrThrow({ where: { id: segunda.id } })).status).toBe('PENDENTE');
  });

  test('dois processadores ao mesmo tempo não invertem a ordem', async () => {
    const conversa = await conversaCom(1);
    await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: texto('primeira') });
    await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: texto('segunda') });
    const envios: string[] = [];
    let seq = 0;
    const provedorPara = (): ProvedorWhatsApp => ({
      baixarMidia: async () => { throw new Error('não usado neste teste'); },
      async enviar(_para, conteudo) {
        if (textoDaSaida(conteudo) === 'primeira') await new Promise((r) => setTimeout(r, 80));
        envios.push(textoDaSaida(conteudo));
        return { wamid: `w-ordem-${++seq}` };
      },
    });
    await Promise.all([processarFila(agora, provedorPara), processarFila(agora, provedorPara)]);
    expect(envios).toEqual(['primeira', 'segunda']);
  });

  test('várias mensagens da mesma conversa saem todas num processamento só', async () => {
    const conversa = await conversaCom(1);
    for (const t of ['a', 'b', 'c']) await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: texto(t) });
    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);
    expect(envios.map((e) => textoDaSaida(e.conteudo))).toEqual(['a', 'b', 'c']);
  });
});

describe('mídia e localização na fila', () => {
  const pdf = Buffer.from('%PDF-1.7 orçamento');
  beforeEach(() => {
    process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'arquivos-'));
  });

  test('mídia: grava tipo, texto e arquivo; o provedor recebe os bytes', async () => {
    const conversa = await conversaCom(1);
    const arquivo = await salvarArquivo({ empresaId: conversa.empresaId, dados: pdf, nome: 'orc.pdf', mime: 'application/pdf' });
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'midia', midia: 'documento', arquivoId: arquivo.id } });
    expect(msg).toMatchObject({ tipo: 'documento', texto: '[documento]', arquivoId: arquivo.id });
    expect((await prisma.conversa.findUniqueOrThrow({ where: { id: conversa.id } })).ultimaMensagem).toBe('[documento]');

    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);
    expect(envios[0].conteudo).toEqual({ tipo: 'midia', midia: 'documento', arquivoId: arquivo.id });
    expect(envios[0].anexo).toMatchObject({ mime: 'application/pdf', nome: 'orc.pdf' });
    expect(envios[0].anexo!.dados.equals(pdf)).toBe(true);
    expect((await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } })).status).toBe('ENVIADA');
  });

  test('arquivo sumiu do disco: erro definitivo, sem novas tentativas', async () => {
    const conversa = await conversaCom(1);
    const arquivo = await salvarArquivo({ empresaId: conversa.empresaId, dados: pdf, nome: 'orc.pdf', mime: 'application/pdf' });
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'midia', midia: 'documento', arquivoId: arquivo.id } });
    rmSync(caminhoAbsoluto(arquivo.caminho));
    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);
    expect(envios).toHaveLength(0);
    expect(await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } })).toMatchObject({
      status: 'ERRO',
      erro: 'Arquivo não encontrado.',
      tentativas: 1,
      proximaTentativaEm: null,
    });
  });

  test('localização: tipo, resumo e envio', async () => {
    const conversa = await conversaCom(1);
    const localizacao = { latitude: -23.5, longitude: -46.6, nome: 'Obra' };
    const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'localizacao', localizacao } });
    expect(msg).toMatchObject({ tipo: 'localizacao', texto: '[localização] Obra', arquivoId: null });
    const { envios, provedorPara } = provedorFalso();
    await processarFila(agora, provedorPara);
    expect(envios[0].conteudo).toEqual({ tipo: 'localizacao', localizacao });
  });
});

test('arquivo que não dá para ler agora (ex.: travado pelo antivírus) volta para nova tentativa, contando a tentativa', async () => {
  process.env.PASTA_ARQUIVOS = mkdtempSync(path.join(tmpdir(), 'arquivos-'));
  const conversa = await conversaCom(1);
  const arquivo = await salvarArquivo({ empresaId: conversa.empresaId, dados: Buffer.from('%PDF-1.7'), nome: 'a.pdf', mime: 'application/pdf' });
  const msg = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo: { tipo: 'midia', midia: 'documento', arquivoId: arquivo.id } });
  // No lugar do arquivo, uma pasta: a leitura falha com erro diferente de 'não existe'
  rmSync(caminhoAbsoluto(arquivo.caminho));
  mkdirSync(caminhoAbsoluto(arquivo.caminho));
  const { envios, provedorPara } = provedorFalso();
  const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await processarFila(agora, provedorPara);
  erro.mockRestore();
  expect(envios).toHaveLength(0);
  const depois = await prisma.mensagem.findUniqueOrThrow({ where: { id: msg.id } });
  expect(depois.status).toBe('PENDENTE');
  expect(depois.tentativas).toBe(1);
  expect(depois.proximaTentativaEm).not.toBeNull();
});
