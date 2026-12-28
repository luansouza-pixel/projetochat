import { beforeEach, expect, test } from 'vitest';
import { prisma } from '../lib/prisma';
import handlerAutorizado from '../pages/api/autorizados/[id]';
import handlerAutorizados from '../pages/api/autorizados/index';
import { autorizarNumero, chamarRota, criarEmpresaTeste, limparBanco, sessaoAdmin } from './banco';

beforeEach(limparBanco);

/** Número ativado com uma conversa aberta na fila. O WhatsApp entregou sem o nono dígito. */
async function cenario() {
  const { empresaId, canalId } = await criarEmpresaTeste();
  const autorizado = await autorizarNumero(empresaId, '5511988887777', 'ativado');
  const contato = await prisma.contato.create({ data: { empresaId, nome: 'Instalador', telefone: '551188887777' } });
  const conversa = await prisma.conversa.create({
    data: { empresaId, canalId, contatoId: contato.id, protocolo: `P-${Math.random()}`, status: 'FILA' },
  });
  const { token } = await sessaoAdmin(empresaId);
  return { autorizado, conversa, token, id: String(autorizado.id) };
}

const statusDa = async (conversaId: number) => (await prisma.conversa.findUniqueOrThrow({ where: { id: conversaId } })).status;
const notaDa = async (conversaId: number) =>
  (await prisma.mensagem.findFirst({ where: { conversaId, origem: 'SISTEMA' }, orderBy: { id: 'desc' } }))?.texto ?? '';

type RespostaEdicao = { autorizado: { situacao: string; telefone: string }; codigo?: string };

test('desativar encerra as conversas abertas do número', async () => {
  const { conversa, token, id } = await cenario();
  const r = await chamarRota(handlerAutorizado, { metodo: 'PUT', query: { id }, corpo: { ativo: false }, token });
  expect(r.status).toBe(200);
  expect(await statusDa(conversa.id)).toBe('FINALIZADO');
  expect(await notaDa(conversa.id)).toContain('desativado');
});

test('novo código encerra as conversas abertas e tira a ativação', async () => {
  const { autorizado, conversa, token, id } = await cenario();
  const r = await chamarRota(handlerAutorizado, { metodo: 'POST', query: { id, acao: 'novo-codigo' }, token });
  expect(r.status).toBe(200);
  expect(await statusDa(conversa.id)).toBe('FINALIZADO');
  expect((await prisma.numeroAutorizado.findUniqueOrThrow({ where: { id: autorizado.id } })).ativadoEm).toBeNull();
});

test('trocar o telefone tira a ativação e devolve um código novo', async () => {
  const { conversa, token, id } = await cenario();
  const r = await chamarRota(handlerAutorizado, { metodo: 'PUT', query: { id }, corpo: { telefone: '(11) 97777-6666' }, token });
  expect(r.status).toBe(200);
  const corpo = r.corpo as RespostaEdicao;
  expect(corpo.codigo).toMatch(/^\d{6}$/);
  expect(corpo.autorizado).toMatchObject({ telefone: '5511977776666', situacao: 'AGUARDANDO_CODIGO' });
  expect(await statusDa(conversa.id)).toBe('FINALIZADO');
});

test('editar só o nome mantém a ativação e a conversa', async () => {
  const { conversa, token, id } = await cenario();
  const r = await chamarRota(handlerAutorizado, { metodo: 'PUT', query: { id }, corpo: { nome: 'Outro nome' }, token });
  expect(r.status).toBe(200);
  const corpo = r.corpo as RespostaEdicao;
  expect(corpo.codigo).toBeUndefined();
  expect(corpo.autorizado.situacao).toBe('ATIVO');
  expect(await statusDa(conversa.id)).toBe('FILA');
});

test('marca e desmarca o número como testador de orçamento', async () => {
  const { token, id } = await cenario();
  const ligar = await chamarRota(handlerAutorizado, { metodo: 'PUT', query: { id }, corpo: { testador: true }, token });
  expect(ligar.status).toBe(200);
  expect((ligar.corpo as { autorizado: { testador: boolean } }).autorizado.testador).toBe(true);
  expect((await prisma.numeroAutorizado.findUniqueOrThrow({ where: { id: Number(id) } })).testador).toBe(true);

  const outro = await chamarRota(handlerAutorizado, { metodo: 'PUT', query: { id }, corpo: { nome: 'Só o nome' }, token });
  expect((outro.corpo as { autorizado: { testador: boolean } }).autorizado.testador).toBe(true);

  const desligar = await chamarRota(handlerAutorizado, { metodo: 'PUT', query: { id }, corpo: { testador: false }, token });
  expect((desligar.corpo as { autorizado: { testador: boolean } }).autorizado.testador).toBe(false);
});

test('assistente de IA começa desligado, liga pela edição e não muda quando o campo não vem', async () => {
  const { token } = await cenario();
  const novo = await chamarRota(handlerAutorizados, { metodo: 'POST', corpo: { nome: 'Maria', telefone: '(11) 96666-5555' }, token });
  expect(novo.status).toBe(201);
  const criado = (novo.corpo as { autorizado: { id: number; assistente: boolean } }).autorizado;
  expect(criado.assistente).toBe(false);
  const editar = async (corpo: object) =>
    ((await chamarRota(handlerAutorizado, { metodo: 'PUT', query: { id: String(criado.id) }, corpo, token })).corpo as { autorizado: { assistente: boolean } }).autorizado.assistente;
  expect(await editar({ assistente: true })).toBe(true);
  expect(await editar({ nome: 'Maria Silva' })).toBe(true);
  expect(await editar({ assistente: false })).toBe(false);
  const ligado = await chamarRota(handlerAutorizados, { metodo: 'POST', corpo: { nome: 'Rui', telefone: '(11) 95555-4444', assistente: true }, token });
  expect((ligado.corpo as { autorizado: { assistente: boolean } }).autorizado.assistente).toBe(true);
});
