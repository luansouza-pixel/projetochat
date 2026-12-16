import type { Prisma } from '@prisma/client';
import { beforeEach, expect, test } from 'vitest';
import { hashCodigo } from '../lib/acesso/codigo';
import { TEXTOS_ACESSO } from '../lib/acesso/textos';
import { modeloInstalador } from '../lib/fluxo/modelo';
import { TEXTO_CHAMANDO_ATENDENTE } from '../lib/fluxo/motor';
import type { Definicao } from '../lib/fluxo/tipos';
import { prisma } from '../lib/prisma';
import { chaveTelefone } from '../lib/telefone';
import { opcoesFila } from '../lib/whatsapp/fila';
import type { ProvedorWhatsApp } from '../lib/whatsapp/provedor';
import { receberMensagem } from '../lib/whatsapp/receber';
import { criarEmpresaTeste, limparBanco } from './banco';

opcoesFila.processarAoEnfileirar = false;

// Quarta-feira 09/12/2026 10:00 em Brasília (dentro do horário do modelo)
const QUARTA_10H = new Date('2026-12-09T13:00:00Z');
const TELEFONE = '5511988887777';
const BOAS_VINDAS = 'Olá, João Instalador! Este é o atendimento aos instaladores.';

const provedor: ProvedorWhatsApp = {
  baixarMidia: async () => { throw new Error('não usado neste teste'); },
  async enviar() {
    return { wamid: `wamid.out.${Math.random()}` };
  },
};

beforeEach(limparBanco);

type Opcoes = {
  fluxo?: 'publicado' | 'inativo' | 'nunca-publicado' | 'nenhum';
  definicao?: Definicao;
  vendedor?: 'ativo' | 'inativo' | 'nenhum';
  ativado?: boolean;
};

let seq = 0;

async function cenario(opcoes: Opcoes = {}) {
  const { empresaId, canalId, departamentoId } = await criarEmpresaTeste();
  const vendedor =
    opcoes.vendedor === 'nenhum'
      ? null
      : await prisma.usuario.create({
          data: { empresaId, nome: 'Carla Vendedora', email: `carla-${empresaId}-${++seq}@teste.local`, senhaHash: 'x', ativo: opcoes.vendedor !== 'inativo' },
        });
  const autorizado = await prisma.numeroAutorizado.create({
    data: {
      empresaId,
      telefone: TELEFONE,
      telefoneChave: chaveTelefone(TELEFONE),
      nome: 'João Instalador',
      vendedorId: vendedor?.id ?? null,
      ativadoEm: opcoes.ativado === false ? null : QUARTA_10H,
    },
  });
  let fluxoId: number | null = null;
  const tipo = opcoes.fluxo ?? 'publicado';
  if (tipo !== 'nenhum') {
    const definicao = (opcoes.definicao ?? modeloInstalador()) as unknown as Prisma.InputJsonObject;
    const fluxo = await prisma.fluxo.create({
      data: {
        empresaId,
        nome: 'Atendimento ao instalador',
        definicao: tipo === 'nunca-publicado' ? {} : definicao,
        rascunho: definicao,
        versao: tipo === 'nunca-publicado' ? 1 : 2,
        ativo: tipo !== 'inativo',
        publicadoEm: tipo === 'nunca-publicado' ? null : QUARTA_10H,
      },
    });
    fluxoId = fluxo.id;
    await prisma.canal.update({ where: { id: canalId }, data: { fluxoId } });
  }
  const canal = await prisma.canal.findUniqueOrThrow({ where: { id: canalId } });
  const receber = (texto: string | undefined, agora = QUARTA_10H) =>
    receberMensagem(canal, { wamid: `wamid.in.${++seq}`, de: TELEFONE, tipo: 'texto', texto, recebidaEm: agora }, agora, provedor);
  return { empresaId, departamentoId, vendedor, autorizado, fluxoId, receber };
}

const conversa = () => prisma.conversa.findFirstOrThrow({ orderBy: { id: 'desc' } });
const saidasBot = async () =>
  (await prisma.mensagem.findMany({ where: { direcao: 'SAIDA', origem: 'BOT' }, orderBy: { id: 'asc' }, select: { texto: true } })).map((m) => m.texto);
const notas = async () =>
  (await prisma.mensagem.findMany({ where: { origem: 'SISTEMA' }, orderBy: { id: 'asc' }, select: { texto: true } })).map((m) => m.texto);

test('primeira mensagem: boas-vindas e menu, nessa ordem, e a conversa continua no bot', async () => {
  const { receber } = await cenario();
  await receber('oi');
  const saidas = await saidasBot();
  expect(saidas).toHaveLength(2);
  expect(saidas[0]).toBe(BOAS_VINDAS);
  expect(saidas[1]).toMatch(/^Como posso ajudar\?\n\n1 - Consultar produto\n2 - Fazer orçamento/);
  const c = await conversa();
  expect(c.status).toBe('BOT');
  expect(c.fluxoEstado).toMatchObject({ passo: 'menu', versao: 2, erros: 0 });
});

test('pergunta e transferência ao vendedor do cadastro com o resumo das respostas', async () => {
  const definicao: Definicao = {
    inicio: 'itens',
    passos: [
      { id: 'itens', nome: 'Itens', tipo: 'pergunta', texto: 'Quais produtos e quantidades?', variavel: 'itens', proximo: 'vendedor' },
      { id: 'vendedor', nome: 'Vendedor', tipo: 'transferir', texto: 'Obrigado!', destino: { tipo: 'vendedor' } },
    ],
  };
  const { receber, vendedor, departamentoId } = await cenario({ definicao });
  await receber('oi');
  expect((await saidasBot()).at(-1)).toBe('Quais produtos e quantidades?');
  await receber('cabo 10m');
  expect(await conversa()).toMatchObject({ status: 'FILA', operadorId: vendedor!.id, departamentoId });
  expect(await notas()).toContain('Transferido pelo fluxo. Respostas: itens: cabo 10m');
});

test('sem vendedor no cadastro, ou com o vendedor desativado, vai para o departamento padrão', async () => {
  for (const vendedor of ['nenhum', 'inativo'] as const) {
    await limparBanco();
    const { receber, departamentoId } = await cenario({ vendedor });
    await receber('oi');
    await receber('4'); // Falar com vendedor
    expect(await conversa()).toMatchObject({ status: 'FILA', operadorId: null, departamentoId });
    expect(await notas()).toContain('Transferido pelo fluxo.');
  }
});

test('duas respostas inválidas seguidas chamam um atendente do departamento padrão', async () => {
  const { receber, departamentoId } = await cenario();
  await receber('oi');
  await receber('banana');
  expect((await conversa()).status).toBe('BOT');
  await receber('abacaxi');
  expect(await conversa()).toMatchObject({ status: 'FILA', departamentoId, operadorId: null });
  expect((await saidasBot()).at(-1)).toBe(TEXTO_CHAMANDO_ATENDENTE);
});

test('canal sem fluxo, fluxo desligado ou nunca publicado: direto para a fila, sem resposta do bot', async () => {
  for (const fluxo of ['nenhum', 'inativo', 'nunca-publicado'] as const) {
    await limparBanco();
    const { receber, departamentoId } = await cenario({ fluxo });
    await receber('oi');
    expect(await conversa()).toMatchObject({ status: 'FILA', departamentoId });
    expect(await saidasBot()).toEqual([]);
  }
});

test('ativação pelo código com fluxo: texto de ativado, boas-vindas e menu, nessa ordem', async () => {
  const { receber, autorizado } = await cenario({ ativado: false });
  await prisma.numeroAutorizado.update({
    where: { id: autorizado.id },
    data: { codigoHash: hashCodigo('123456', autorizado.id), codigoExpiraEm: new Date(QUARTA_10H.getTime() + 86400000) },
  });
  await receber('123456');
  const saidas = await saidasBot();
  expect(saidas).toHaveLength(3);
  expect(saidas[0]).toBe(TEXTOS_ACESSO.ativadoComFluxo);
  expect(saidas[1]).toBe(BOAS_VINDAS);
  expect(saidas[2]).toMatch(/^Como posso ajudar\?/);
  expect((await conversa()).status).toBe('BOT');
});

test('conversa que já está com a equipe não passa pelo fluxo', async () => {
  const { receber } = await cenario();
  await receber('oi');
  await receber('2');
  const antes = (await saidasBot()).length;
  await receber('oi de novo');
  expect((await saidasBot()).length).toBe(antes);
  expect((await conversa()).status).toBe('FILA');
});

test('fluxo publicado de novo no meio da conversa: ela recomeça do início', async () => {
  const { receber, fluxoId } = await cenario();
  await receber('oi');
  await prisma.fluxo.update({ where: { id: fluxoId! }, data: { versao: { increment: 1 } } });
  await receber('1');
  const saidas = await saidasBot();
  expect(saidas).toHaveLength(4);
  expect(saidas[2]).toBe(BOAS_VINDAS);
});

test('encerrar finaliza a conversa com nota; a próxima mensagem abre outra e o fluxo recomeça', async () => {
  const definicao: Definicao = {
    inicio: 'm',
    passos: [
      { id: 'm', nome: 'Menu', tipo: 'menu', texto: 'Escolha', opcoes: [{ id: 'o', rotulo: 'Sair', proximo: 'fim' }] },
      { id: 'fim', nome: 'Fim', tipo: 'encerrar', texto: 'Até logo!' },
    ],
  };
  const { receber } = await cenario({ definicao });
  await receber('oi');
  await receber('1');
  const encerrada = await conversa();
  expect(encerrada).toMatchObject({ status: 'FINALIZADO', finalizadaEm: QUARTA_10H });
  expect(await notas()).toContain('Conversa encerrada pelo fluxo.');
  expect((await saidasBot()).at(-1)).toBe('Até logo!');

  await receber('oi');
  const nova = await conversa();
  expect(nova.id).not.toBe(encerrada.id);
  expect(nova.status).toBe('BOT');
  expect((await saidasBot()).at(-1)).toBe('Escolha\n\n1 - Sair');
});

test('transferência para um departamento; se ele foi apagado depois, vai para o padrão', async () => {
  const { receber, empresaId, fluxoId, departamentoId } = await cenario();
  const suporte = await prisma.departamento.create({ data: { empresaId, nome: 'Suporte' } });
  const definicao: Definicao = {
    inicio: 'm',
    passos: [
      { id: 'm', nome: 'Menu', tipo: 'menu', texto: 'Escolha', opcoes: [{ id: 'o', rotulo: 'Suporte', proximo: 't' }] },
      { id: 't', nome: 'Suporte', tipo: 'transferir', destino: { tipo: 'departamento', departamentoId: suporte.id } },
    ],
  };
  await prisma.fluxo.update({ where: { id: fluxoId! }, data: { definicao: definicao as unknown as Prisma.InputJsonObject } });
  await receber('oi');
  await receber('1');
  const primeira = await conversa();
  expect(primeira).toMatchObject({ status: 'FILA', departamentoId: suporte.id, operadorId: null });

  await prisma.conversa.update({ where: { id: primeira.id }, data: { status: 'FINALIZADO' } });
  await prisma.departamento.delete({ where: { id: suporte.id } });
  await receber('oi');
  await receber('1');
  expect(await conversa()).toMatchObject({ status: 'FILA', departamentoId });
});
