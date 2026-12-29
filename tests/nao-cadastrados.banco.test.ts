import type { Canal } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { prisma } from '../lib/prisma';
import { opcoesFila } from '../lib/whatsapp/fila';
import { esquecerTudo, guardarNaoCadastrado, listarNaoCadastrados } from '../lib/whatsapp/naoCadastrados';
import type { ProvedorWhatsApp } from '../lib/whatsapp/provedor';
import { receberMensagem } from '../lib/whatsapp/receber';
import type { MensagemEntrada } from '../lib/whatsapp/tipos';
import handler from '../pages/api/nao-cadastrados';
import { autorizarNumero, chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin, sessaoCom } from './banco';

opcoesFila.processarAoEnfileirar = false;

const TELEFONE = '5511988887777';
const provedor = { enviar: vi.fn(), baixarMidia: vi.fn() } as unknown as ProvedorWhatsApp;
let empresaId: number;
let canal: Canal;
let token: string;
let seq = 0;

const mensagem = (texto: string, de = TELEFONE, em = new Date()): MensagemEntrada => ({ wamid: `NC${++seq}`, de, nomePerfil: 'Luan', tipo: 'texto', texto, recebidaEm: em });
const receber = (m: MensagemEntrada) => receberMensagem(canal, m, m.recebidaEm, provedor);
const chamar = (metodo: string, corpo?: Record<string, unknown>, t = token) => chamarRota(handler, { metodo, token: t, corpo });

beforeEach(async () => {
  await limparBanco();
  esquecerTudo();
  const ids = await criarEmpresaTeste();
  empresaId = ids.empresaId;
  canal = await prisma.canal.update({ where: { id: ids.canalId }, data: { provedor: 'WHATSAPP_QRCODE' } });
  ({ token } = await sessaoAdmin(empresaId));
});
afterEach(() => esquecerTudo());

describe('quem escreve sem cadastro no canal QR Code', () => {
  test('aparece na lista, sem o texto, e nada vai para o banco', async () => {
    await receber(mensagem('oi'));
    await receber(mensagem('tem cabo?'));
    const r = await chamar('GET');
    expect(r.status).toBe(200);
    expect(r.corpo).toEqual([{ canalId: canal.id, telefone: TELEFONE, nome: 'Luan', quantidade: 2, ultimaEm: expect.anything() }]);
    expect(JSON.stringify(r.corpo)).not.toContain('cabo');
    expect(await prisma.contato.count()).toBe(0);
    expect(await prisma.eventoBot.count()).toBe(0);
    expect(provedor.enviar).not.toHaveBeenCalled();
  });

  test('número desativado de propósito não aparece', async () => {
    await autorizarNumero(empresaId, TELEFONE, 'desativado');
    await receber(mensagem('oi'));
    expect((await chamar('GET')).corpo).toEqual([]);
  });

  test('cadastrar: número já ativado, conversa aberta com todas as mensagens e fora da lista', async () => {
    await receber(mensagem('oi'));
    await receber(mensagem('tem cabo?'));
    const r = await chamar('POST', { acao: 'cadastrar', canalId: canal.id, telefone: TELEFONE, nome: 'Luan Teste', assistente: true });
    expect(r.status).toBe(201);
    const numero = await prisma.numeroAutorizado.findFirstOrThrow({ where: { empresaId } });
    expect(numero).toMatchObject({ nome: 'Luan Teste', telefone: TELEFONE, ativo: true, assistente: true });
    expect(numero.ativadoEm).not.toBeNull();
    const conversa = await prisma.conversa.findFirstOrThrow({ include: { mensagens: { where: { direcao: 'ENTRADA', origem: 'CONTATO' }, orderBy: { id: 'asc' } } } });
    expect(conversa.status).toBe('FILA');
    expect(conversa.mensagens.map((m) => m.texto)).toEqual(['oi', 'tem cabo?']);
    expect(r.corpo).toEqual({ conversaId: conversa.id, status: 'FILA' });
    expect((await chamar('GET')).corpo).toEqual([]);
  });

  test('cadastrado pelo caminho normal: some da lista', async () => {
    await receber(mensagem('oi'));
    await autorizarNumero(empresaId, TELEFONE);
    expect((await chamar('GET')).corpo).toEqual([]);
  });

  test('ignorar: some e não volta quando a pessoa escreve de novo', async () => {
    await receber(mensagem('oi'));
    expect((await chamar('POST', { acao: 'ignorar', canalId: canal.id, telefone: TELEFONE })).status).toBe(200);
    await receber(mensagem('oi de novo'));
    expect((await chamar('GET')).corpo).toEqual([]);
  });

  test('quem não está mais na espera: 404 e nada é cadastrado', async () => {
    const r = await chamar('POST', { acao: 'cadastrar', canalId: canal.id, telefone: TELEFONE, nome: 'X' });
    expect(r.status).toBe(404);
    expect(await prisma.numeroAutorizado.count()).toBe(0);
  });

  test('sem permissão: 403; outra empresa não vê nem cadastra', async () => {
    await receber(mensagem('oi'));
    const semPermissao = await sessaoCom(empresaId, ['atendimento.ver', 'atendimento.responder']);
    expect((await chamar('GET', undefined, semPermissao)).status).toBe(403);
    const outra = await prisma.empresa.create({ data: { nome: 'Outra', cnpj: '99888777000166' } });
    const { token: deFora } = await sessaoAdmin(outra.id);
    expect((await chamar('GET', undefined, deFora)).corpo).toEqual([]);
    expect((await chamar('POST', { acao: 'cadastrar', canalId: canal.id, telefone: TELEFONE, nome: 'X' }, deFora)).status).toBe(404);
  });

  test('canal oficial não usa a lista: segue a recusa de sempre', async () => {
    canal = await prisma.canal.update({ where: { id: canal.id }, data: { provedor: 'DIALOG360' } });
    await receber(mensagem('oi'));
    expect((await chamar('GET')).corpo).toEqual([]);
    expect(await prisma.eventoBot.count({ where: { tipo: 'ACESSO_NEGADO' } })).toBe(1);
  });
});

describe('espera em memória', () => {
  test('some depois de 24 horas e guarda só as 20 últimas mensagens de cada um', () => {
    const agora = new Date('2026-12-29T12:00:00Z');
    guardarNaoCadastrado({ id: 1, empresaId: 9 }, mensagem('velha', '5511900000001', new Date(agora.getTime() - 25 * 3600_000)));
    for (let i = 0; i < 25; i++) guardarNaoCadastrado({ id: 1, empresaId: 9 }, mensagem(`m${i}`, TELEFONE, agora));
    const lista = listarNaoCadastrados(9, agora);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ telefone: TELEFONE, quantidade: 20 });
  });
});
