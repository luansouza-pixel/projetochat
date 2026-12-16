import { describe, expect, it } from 'vitest';
import { avancar, continuarAposConsulta, textoOpcoesProduto, TEXTO_CHAMANDO_ATENDENTE, TEXTO_CONSULTA_INDISPONIVEL, TEXTO_INVALIDO, TEXTO_RESPOSTA_VAZIA, TEXTO_VOLTAR_MENU } from '../lib/fluxo/motor';
import type { Definicao } from '../lib/fluxo/tipos';
import { validarDefinicao } from '../lib/fluxo/validar';

// Passo "Consulta de produto": o motor pede a consulta (ação) e quem chamou devolve o resultado.

const DEF: Definicao = {
  inicio: 'consulta',
  passos: [
    { id: 'consulta', nome: 'Consulta', tipo: 'consulta_produto', texto: 'Digite o código ou nome:', tabela: 'PSCF30', proximo: 'depois' },
    {
      id: 'depois',
      nome: 'Depois',
      tipo: 'menu',
      texto: 'Algo mais?',
      opcoes: [
        { id: 'o1', rotulo: 'Outro produto', proximo: 'consulta' },
        { id: 'o2', rotulo: 'Vendedor', proximo: 'vend' },
      ],
    },
    { id: 'vend', nome: 'Vendedor', tipo: 'transferir', destino: { tipo: 'vendedor' } },
  ],
};
const ctx = { fluxoId: 1, versao: 1, agora: new Date('2026-12-09T13:00:00Z'), nome: 'João', vendedor: 'Carla' };

describe('passo Consulta de produto', () => {
  it('pergunta e, com a resposta, pede a consulta na tabela do passo', () => {
    const inicio = avancar(DEF, null, { texto: 'oi' }, ctx);
    expect(inicio.saidas).toEqual(['Digite o código ou nome:']);
    expect(inicio.estado.passo).toBe('consulta');

    const r = avancar(DEF, inicio.estado, { texto: ' cabo 2,5 ' }, ctx);
    expect(r.acao).toEqual({ tipo: 'consultar', busca: 'cabo 2,5', tabela: 'PSCF30' });
    expect(r.saidas).toEqual([]);
    expect(r.estado.passo).toBe('consulta');
    expect(r.estado.variaveis.produto).toBe('cabo 2,5');
  });

  it('encontrou (sem lista de produtos, formato antigo): manda o resultado e segue para o próximo passo', () => {
    const pedido = avancar(DEF, avancar(DEF, null, { texto: 'oi' }, ctx).estado, { texto: 'cabo' }, ctx);
    const r = continuarAposConsulta(DEF, pedido.estado, { texto: 'Encontrei este produto: ...', encontrou: true }, ctx);
    expect(r.saidas).toEqual(['Encontrei este produto: ...', 'Algo mais?\n\n1 - Outro produto\n2 - Vendedor']);
    expect(r.estado.passo).toBe('depois');
    expect(r.acao).toBeUndefined();
  });

  it('não encontrou: avisa, lembra do "menu" e espera outro texto no mesmo passo', () => {
    const pedido = avancar(DEF, avancar(DEF, null, { texto: 'oi' }, ctx).estado, { texto: 'xyz' }, ctx);
    const r = continuarAposConsulta(DEF, pedido.estado, { texto: 'Não encontrei produto para "xyz".', encontrou: false }, ctx);
    expect(r.saidas).toEqual([`Não encontrei produto para "xyz".\n\n${TEXTO_VOLTAR_MENU}`]);
    expect(r.estado.passo).toBe('consulta');
    // e a próxima mensagem é outra busca
    expect(avancar(DEF, r.estado, { texto: 'fio' }, ctx).acao).toEqual({ tipo: 'consultar', busca: 'fio', tabela: 'PSCF30' });
  });

  it('ERP fora do ar: avisa e passa para o departamento padrão (sem dado inventado)', () => {
    const pedido = avancar(DEF, avancar(DEF, null, { texto: 'oi' }, ctx).estado, { texto: 'cabo' }, ctx);
    const r = continuarAposConsulta(DEF, pedido.estado, { falhou: true }, ctx);
    expect(r.saidas).toEqual([TEXTO_CONSULTA_INDISPONIVEL, TEXTO_CHAMANDO_ATENDENTE]);
    expect(r.acao).toEqual({ tipo: 'transferir', destino: { tipo: 'padrao' } });
    expect(r.estado.passo).toBeNull();
  });

  it('foto ou áudio sem texto não dispara consulta', () => {
    const r = avancar(DEF, avancar(DEF, null, { texto: 'oi' }, ctx).estado, { texto: '' }, ctx);
    expect(r.acao).toBeUndefined();
    expect(r.saidas).toEqual([`${TEXTO_RESPOSTA_VAZIA}\n\nDigite o código ou nome:`]);
  });

  it('"menu" no meio da consulta volta ao início em vez de buscar', () => {
    const r = avancar(DEF, avancar(DEF, null, { texto: 'oi' }, ctx).estado, { texto: 'Menu' }, ctx);
    expect(r.acao).toBeUndefined();
    expect(r.saidas).toEqual(['Digite o código ou nome:']);
  });
});

describe('validação do passo Consulta de produto', () => {
  it('fluxo com consulta é publicável', () => {
    expect(validarDefinicao(DEF, [], ['PSD', 'PSCF30', 'PSCF50']).problemas).toEqual([]);
  });
  it('tabela que não existe na integração impede a publicação', () => {
    expect(validarDefinicao(DEF, [], ['PSD']).problemas).toContain('"Consulta": a tabela de preço "PSCF30" não existe na integração com o ERP.');
  });
  it('sem próximo passo nem texto', () => {
    const def: Definicao = { inicio: 'c', passos: [{ id: 'c', nome: 'C', tipo: 'consulta_produto', texto: ' ', tabela: '', proximo: null }] };
    expect(validarDefinicao(def, []).problemas).toEqual(['"C": o texto está vazio.', '"C": escolha a tabela de preço.', '"C": escolha o próximo passo.']);
  });
});

// ---- Lista, detalhe e opções (Task 8 do Plano 5) ----

const produto = (codigo: string, nome: string) => ({ codigo, nome, unidade: 'RL', detalhe: `*${codigo} - ${nome}*\nPreço de referência (PSCF 30%): R$ 10,00 / RL\nDisponível: 5 RL` });
const P1 = produto('10234', 'CABO 2,5MM');
const P2 = produto('10235', 'CABO 4MM');
const P3 = produto('10236', 'CABO 6MM');

/** Conversa parada no passo de consulta, com o resultado da busca "cabo" já devolvido */
function depoisDaBusca(produtos: (typeof P1)[], def: Definicao = DEF) {
  const pedido = avancar(def, avancar(def, null, { texto: 'oi' }, ctx).estado, { texto: 'cabo' }, ctx);
  return continuarAposConsulta(def, pedido.estado, { texto: '(texto antigo)', encontrou: true, produtos }, ctx);
}

describe('consulta com lista e detalhe', () => {
  it('1 resultado: mostra o detalhe com as opções e espera a escolha no mesmo passo', () => {
    const r = depoisDaBusca([P1]);
    expect(r.saidas).toEqual([`Encontrei este produto:\n\n${P1.detalhe}\n\n${textoOpcoesProduto(false)}`]);
    expect(r.estado.passo).toBe('consulta');
    expect(r.estado.consulta?.escolhido).toBe('10234');
    expect(r.acao).toBeUndefined();
  });

  it('opções sem passo de orçamento: 2. Nova consulta e 3. Menu', () => {
    expect(textoOpcoesProduto(false)).toBe('O que deseja fazer?\n2. Nova consulta\n3. Menu');
    expect(textoOpcoesProduto(true)).toBe('O que deseja fazer?\n1. Adicionar ao orçamento\n2. Nova consulta\n3. Menu');
  });

  it('3 resultados: lista numerada; "2" mostra o detalhe do segundo', () => {
    const lista = depoisDaBusca([P1, P2, P3]);
    expect(lista.saidas).toEqual([
      'Encontrei 3 produtos:\n\n1. 10234 - CABO 2,5MM\n2. 10235 - CABO 4MM\n3. 10236 - CABO 6MM\n\nResponda com o número ou faça outra busca.',
    ]);
    expect(lista.estado.passo).toBe('consulta');

    const detalhe = avancar(DEF, lista.estado, { texto: '2' }, ctx);
    expect(detalhe.saidas).toEqual([`${P2.detalhe}\n\n${textoOpcoesProduto(false)}`]);
    expect(detalhe.estado.consulta?.escolhido).toBe('10235');
    expect(detalhe.acao).toBeUndefined();
  });

  it('número fora da lista é inválido e repete a lista', () => {
    const lista = depoisDaBusca([P1, P2, P3]);
    const r = avancar(DEF, lista.estado, { texto: '9' }, ctx);
    expect(r.saidas).toEqual([`${TEXTO_INVALIDO}\n\n${lista.saidas[0]}`]);
    expect(r.estado.erros).toBe(1);
  });

  it('texto novo na lista é outra busca', () => {
    const lista = depoisDaBusca([P1, P2, P3]);
    expect(avancar(DEF, lista.estado, { texto: 'disjuntor' }, ctx).acao).toEqual({ tipo: 'consultar', busca: 'disjuntor', tabela: 'PSCF30' });
  });

  it('no detalhe: 1 sem passo de orçamento é inválido; 2 pergunta de novo; 3 segue o próximo passo', () => {
    const detalhe = depoisDaBusca([P1]);
    expect(avancar(DEF, detalhe.estado, { texto: '1' }, ctx).saidas).toEqual([`${TEXTO_INVALIDO}\n\n${textoOpcoesProduto(false)}`]);

    const nova = avancar(DEF, detalhe.estado, { texto: '2' }, ctx);
    expect(nova.saidas).toEqual(['Digite o código ou nome:']);
    expect(nova.estado.passo).toBe('consulta');
    expect(nova.estado.consulta).toBeUndefined();

    const seguir = avancar(DEF, detalhe.estado, { texto: '3' }, ctx);
    expect(seguir.saidas).toEqual(['Algo mais?\n\n1 - Outro produto\n2 - Vendedor']);
    expect(seguir.estado.passo).toBe('depois');
  });

  it('no detalhe, texto que não é opção é outra busca', () => {
    const detalhe = depoisDaBusca([P1]);
    expect(avancar(DEF, detalhe.estado, { texto: 'fio 10mm' }, ctx).acao).toEqual({ tipo: 'consultar', busca: 'fio 10mm', tabela: 'PSCF30' });
  });
});

describe('validação: "Adicionar ao orçamento" precisa apontar para um passo de orçamento', () => {
  it('orçamento apontando para passo que não é de orçamento impede a publicação', () => {
    const def: Definicao = { ...DEF, passos: DEF.passos.map((p) => (p.id === 'consulta' ? { ...p, orcamento: 'depois' } : p)) };
    expect(validarDefinicao(def, [], ['PSCF30']).problemas).toContain('"Consulta": "Adicionar ao orçamento" precisa levar a um passo de orçamento.');
  });
});
