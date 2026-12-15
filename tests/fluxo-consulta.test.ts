import { describe, expect, it } from 'vitest';
import { avancar, continuarAposConsulta, TEXTO_CHAMANDO_ATENDENTE, TEXTO_CONSULTA_INDISPONIVEL, TEXTO_RESPOSTA_VAZIA, TEXTO_VOLTAR_MENU } from '../lib/fluxo/motor';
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

  it('encontrou: manda o resultado e segue para o próximo passo', () => {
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
