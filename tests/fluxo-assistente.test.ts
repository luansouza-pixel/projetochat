import { describe, expect, it } from 'vitest';
import { novoPasso, removerPasso } from '../lib/fluxo/edicao';
import {
  avancar,
  continuarAposConsulta,
  continuarAposInterpretacao,
  textoOpcoesProduto,
  TEXTO_ASSISTENTE_AJUDA,
  TEXTO_ASSISTENTE_NAO_ENTENDI,
  TEXTO_ASSISTENTE_SO_TEXTO,
  TEXTO_CHAMANDO_ATENDENTE,
  TEXTO_CONSULTA_INDISPONIVEL,
} from '../lib/fluxo/motor';
import type { Definicao, EstadoFluxo, Intencao, PassoAssistente } from '../lib/fluxo/tipos';
import { validarDefinicao } from '../lib/fluxo/validar';

const IA: PassoAssistente = { id: 'ia', nome: 'Assistente', tipo: 'assistente', texto: 'Oi, {nome}! O que procura?', tabela: 'PSD', proximo: 'menu', desligado: 'consulta', orcamento: 'orc' };
const DEF: Definicao = {
  inicio: 'ia',
  passos: [
    IA,
    { id: 'consulta', nome: 'Consulta', tipo: 'consulta_produto', texto: 'Código?', tabela: 'PSD', proximo: 'fim' },
    { id: 'menu', nome: 'Menu', tipo: 'menu', texto: 'Menu', opcoes: [{ id: 'o1', rotulo: 'Sair', proximo: 'fim' }] },
    { id: 'orc', nome: 'Orçamento', tipo: 'orcamento', tabela: 'PSD', proximo: 'fim' },
    { id: 'fim', nome: 'Fim', tipo: 'encerrar', texto: 'Tchau' },
  ],
};
const ctx = (assistente: boolean | undefined = true) => ({ fluxoId: 1, versao: 1, agora: new Date('2026-12-28T13:00:00Z'), nome: 'João', vendedor: null, assistente });
const produto = (codigo: string) => ({ codigo, nome: `CABO ${codigo}`, unidade: 'M', detalhe: `detalhe ${codigo}` });
const PADRAO = { tipo: 'transferir', destino: { tipo: 'padrao' } };

const noPasso = () => avancar(DEF, null, { texto: 'oi' }, ctx()).estado;
const dizer = (estado: EstadoFluxo, texto: string | undefined, def = DEF) => avancar(def, estado, { texto }, ctx());
const entender = (estado: EstadoFluxo, intencao: Intencao, def = DEF) => continuarAposInterpretacao(def, estado, intencao, ctx());
const achar = (estado: EstadoFluxo, ...codigos: string[]) =>
  continuarAposConsulta(DEF, estado, { texto: codigos.length ? 'achei' : 'Não encontrei', encontrou: codigos.length > 0, produtos: codigos.map(produto) }, ctx());
/** Conversa já com a lista (ou o detalhe) na tela */
const comProdutos = (...codigos: string[]) => achar(entender(dizer(noPasso(), 'tem cabo?').estado, { tipo: 'buscar', busca: 'cabo' }).estado, ...codigos).estado;

describe('liga/desliga', () => {
  it('desligado (ou sem informação) segue pelo outro caminho, sem mostrar o passo', () => {
    for (const ligado of [false, undefined]) {
      const c = { ...ctx(), assistente: ligado };
      expect(avancar(DEF, null, { texto: 'oi' }, c)).toMatchObject({ saidas: ['Código?'], estado: { passo: 'consulta' } });
    }
  });
  it('desligado no meio da conversa vale já na próxima mensagem', () => {
    const r = avancar(DEF, noPasso(), { texto: 'tem cabo?' }, ctx(false));
    expect(r).toMatchObject({ saidas: ['Código?'], estado: { passo: 'consulta' } });
    expect(r.acao).toBeUndefined();
  });
});

describe('mensagem livre', () => {
  it('mostra a abertura e pede a interpretação com as últimas 5 falas', () => {
    const inicio = avancar(DEF, null, { texto: 'oi' }, ctx());
    expect(inicio).toMatchObject({ saidas: ['Oi, João! O que procura?'], estado: { passo: 'ia' } });
    let r = inicio;
    for (const t of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) r = dizer(r.estado, t);
    expect(r.saidas).toEqual([]);
    expect(r.acao).toEqual({ tipo: 'interpretar', falas: ['a2', 'a3', 'a4', 'a5', 'a6'] });
  });

  it('texto enorme é cortado em 500 caracteres', () => {
    expect(dizer(noPasso(), 'x'.repeat(5000)).acao).toEqual({ tipo: 'interpretar', falas: ['x'.repeat(500)] });
  });

  it('buscar pede a consulta com a tabela do passo', () => {
    const r = entender(dizer(noPasso(), 'tem cabo?').estado, { tipo: 'buscar', busca: 'cabo' });
    expect(r.acao).toEqual({ tipo: 'consultar', busca: 'cabo', tabela: 'PSD' });
    expect(r.estado.variaveis.produto).toBe('cabo');
  });

  it('resultado: um produto, vários, nenhum e ERP fora do ar', () => {
    const buscando = entender(dizer(noPasso(), 'tem cabo?').estado, { tipo: 'buscar', busca: 'cabo' }).estado;
    expect(achar(buscando, '10').saidas).toEqual([`Encontrei este produto:\n\ndetalhe 10\n\n${textoOpcoesProduto(true)}`]);
    expect(achar(buscando, '10', '20').saidas[0]).toContain('2. 20 - CABO 20');
    const nada = achar(buscando);
    expect(nada.saidas[0]).toContain('Não encontrei');
    expect(nada.saidas[0]).toContain('*atendente*');
    expect(nada.estado.passo).toBe('ia');
    const fora = continuarAposConsulta(DEF, buscando, { falhou: true }, ctx());
    expect(fora).toMatchObject({ saidas: [TEXTO_CONSULTA_INDISPONIVEL, TEXTO_CHAMANDO_ATENDENTE], acao: PADRAO });
  });
});

describe('escolhas por número não usam a IA', () => {
  it.each(['2', 'o 2', 'item 2'])('lista: "%s"', (texto) => {
    const r = dizer(comProdutos('10', '20'), texto);
    expect(r.acao).toBeUndefined();
    expect(r.saidas[0]).toContain('detalhe 20');
  });
  it('texto com número no fim é mensagem livre', () => {
    expect(dizer(comProdutos('10', '20'), 'cabo 2').acao).toMatchObject({ tipo: 'interpretar' });
  });
  it('detalhe: 1 orçamento, 2 outra pergunta, 3 próximo passo', () => {
    const um = dizer(comProdutos('10'), '1');
    expect(um.acao).toEqual({ tipo: 'orcamento', passo: 'orc' });
    expect(um.estado.variaveis.produtoEscolhido).toBe('10');
    expect(um.estado.assistente).toBeUndefined();
    expect(dizer(comProdutos('10'), '2')).toMatchObject({ saidas: ['Oi, João! O que procura?'], estado: { passo: 'ia' } });
    expect(dizer(comProdutos('10'), '3').estado.passo).toBe('menu');
  });
});

describe('outras intenções', () => {
  it('atendente: digitado ou entendido pela IA', () => {
    const digitado = dizer(noPasso(), 'Atendente');
    expect(digitado).toMatchObject({ saidas: [TEXTO_CHAMANDO_ATENDENTE], acao: PADRAO });
    expect(dizer(noPasso(), 'atendente!').acao).toEqual(PADRAO);
    const entendido = entender(dizer(noPasso(), 'quero falar com alguém').estado, { tipo: 'atendente' });
    expect(entendido).toMatchObject({ saidas: [TEXTO_CHAMANDO_ATENDENTE], acao: PADRAO });
    expect(entendido.estado.assistente).toBeUndefined();
  });
  it('menu recomeça o fluxo', () => expect(dizer(comProdutos('10'), 'menu').saidas).toEqual(['Oi, João! O que procura?']));
  it('orçamento: vai ao passo; sem ele, chama atendente', () => {
    expect(entender(noPasso(), { tipo: 'orcamento' }).acao).toEqual({ tipo: 'orcamento', passo: 'orc' });
    const sem = { ...DEF, passos: DEF.passos.map((p) => (p.id === 'ia' ? { ...IA, orcamento: null } : p)) };
    expect(entender(noPasso(), { tipo: 'orcamento' }, sem).acao).toEqual(PADRAO);
  });
  it('saudação explica o que fazer', () => {
    expect(entender(noPasso(), { tipo: 'saudacao' })).toMatchObject({ saidas: [TEXTO_ASSISTENTE_AJUDA], estado: { passo: 'ia' } });
  });
  it('não entendeu: avisa na primeira e chama atendente na segunda seguida', () => {
    const uma = entender(noPasso(), { tipo: 'nao_entendi' });
    expect(uma.saidas).toEqual([TEXTO_ASSISTENTE_NAO_ENTENDI]);
    expect(entender(uma.estado, { tipo: 'nao_entendi' }).acao).toEqual(PADRAO);
    const nomeio = achar(entender(uma.estado, { tipo: 'buscar', busca: 'x' }).estado);
    expect(entender(nomeio.estado, { tipo: 'nao_entendi' }).acao).toBeUndefined();
  });
  it.each([undefined, '', '[imagem]', '[áudio]', '[localização] Obra'])('sem texto escrito (%s): pede para escrever', (texto) => {
    const uma = dizer(noPasso(), texto);
    expect(uma.saidas).toEqual([TEXTO_ASSISTENTE_SO_TEXTO]);
    expect(uma.acao).toBeUndefined();
    expect(dizer(uma.estado, texto).acao).toEqual(PADRAO);
  });
});

describe('publicação e edição', () => {
  const problemas = (mudanca: Partial<PassoAssistente>, extra: Definicao['passos'] = []) =>
    validarDefinicao({ ...DEF, passos: [...DEF.passos.map((p) => (p.id === 'ia' ? { ...IA, ...mudanca } : p)), ...extra] }, [], ['PSD']).problemas.join('\n');

  it('passo completo é publicado', () => expect(problemas({})).toBe(''));
  it('acusa o que falta', () => {
    expect(problemas({ texto: ' ' })).toContain('o texto está vazio');
    expect(problemas({ tabela: 'SUMIU' })).toContain('"SUMIU" não existe');
    expect(problemas({ proximo: null })).toContain('escolha o próximo passo');
    expect(problemas({ desligado: null })).toContain('com o assistente desligado');
    expect(problemas({ orcamento: 'fim' })).toContain('passo de orçamento');
  });
  it('caminho desligado que volta ao próprio passo é laço', () => {
    expect(problemas({ desligado: 'volta' }, [{ id: 'volta', nome: 'Volta', tipo: 'mensagem', texto: 'x', proximo: 'ia' }])).toContain('se repete sem esperar resposta');
  });
  it('criar e remover passos', () => {
    expect(novoPasso('assistente', [])).toMatchObject({ tipo: 'assistente', nome: 'Assistente de IA', tabela: 'PSD', proximo: null, desligado: null });
    const campos = (id: string) => removerPasso(DEF, id).passos.find((p) => p.id === 'ia');
    expect(campos('menu')).toMatchObject({ proximo: null });
    expect(campos('consulta')).toMatchObject({ desligado: null });
    expect(campos('orc')).toMatchObject({ orcamento: null });
  });
});
