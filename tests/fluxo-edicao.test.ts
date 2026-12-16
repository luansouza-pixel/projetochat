import { describe, expect, it, vi } from 'vitest';
import { colunasDoEditor, moverPasso, novaOpcao, novoPasso, referenciasPara, removerPasso } from '../lib/fluxo/edicao';
import { modeloInstalador } from '../lib/fluxo/modelo';
import type { PassoMenu } from '../lib/fluxo/tipos';
import { TIPOS_PASSO } from '../lib/fluxo/tipos';
import { validarDefinicao } from '../lib/fluxo/validar';
import { podeSair, protegerSaida } from '../lib/saida';

describe('edição do fluxo', () => {
  it('passo novo tem identificador único e campos vazios para preencher', () => {
    const def = modeloInstalador();
    for (const tipo of TIPOS_PASSO) {
      const passo = novoPasso(tipo, def.passos);
      expect(def.passos.some((p) => p.id === passo.id)).toBe(false);
      expect(passo.tipo).toBe(tipo);
      def.passos.push(passo);
    }
    const a = novoPasso('mensagem', def.passos);
    const b = novoPasso('mensagem', [...def.passos, a]);
    expect(a.id).not.toBe(b.id);
    const pergunta = def.passos.find((p) => p.tipo === 'pergunta' && p.id !== 'itens')!;
    expect(pergunta).toMatchObject({ variavel: 'resposta', texto: '', proximo: null });
    expect(novoPasso('pergunta', def.passos)).toMatchObject({ variavel: 'resposta_2' });
  });

  it('referências: quem aponta para o passo', () => {
    expect(referenciasPara(modeloInstalador(), 'menu')).toEqual([
      'Horário (segunda a sexta)',
      'Horário (sábado)',
      'Consultar produto',
      'Fazer orçamento',
      'Meus orçamentos',
      'Lojas e horário',
    ]);
    expect(referenciasPara(modeloInstalador(), 'orcamento')).toEqual(['Menu principal', 'Consultar produto']);
  });

  it('remover passo limpa as referências e a publicação passa a acusar', () => {
    const def = removerPasso(modeloInstalador(), 'orcamento');
    expect(def.passos.some((p) => p.id === 'orcamento')).toBe(false);
    const menu = def.passos.find((p) => p.id === 'menu') as PassoMenu;
    expect(menu.opcoes[1].proximo).toBeNull();
    // a consulta perde a opção "Adicionar ao orçamento" (continua publicável sem ela)
    expect(def.passos.find((p) => p.id === 'consulta')).toMatchObject({ orcamento: null });
    expect(validarDefinicao(def, [1]).problemas).toEqual(['"Menu principal": a opção 2 — escolha o próximo passo.']);
  });

  it('remover o passo inicial deixa o fluxo sem início', () => {
    const def = removerPasso(modeloInstalador(), 'boas_vindas');
    expect(def.inicio).toBe('');
    expect(validarDefinicao(def, [1]).problemas).toContain('O passo inicial não existe.');
  });

  it('mover sobe e desce sem sair dos limites', () => {
    const ids = (d: ReturnType<typeof modeloInstalador>) => d.passos.map((p) => p.id).slice(0, 3);
    expect(ids(moverPasso(modeloInstalador(), 'horario_semana', -1))).toEqual(['horario_semana', 'boas_vindas', 'horario_sabado']);
    expect(ids(moverPasso(modeloInstalador(), 'boas_vindas', -1))).toEqual(['boas_vindas', 'horario_semana', 'horario_sabado']);
    expect(moverPasso(modeloInstalador(), 'fila_expediente', 1).passos.at(-1)!.id).toBe('fila_expediente');
  });

  it('colunas da tela de edição conforme a largura disponível', () => {
    expect(colunasDoEditor(1100, false)).toBe(3);
    expect(colunasDoEditor(900, false)).toBe(3);
    // tela de 1280 px: sobram ~680 px; em três colunas a edição do passo ficaria com ~120 px
    expect(colunasDoEditor(680, false)).toBe(2);
    expect(colunasDoEditor(560, false)).toBe(2);
    expect(colunasDoEditor(424, false)).toBe(1);
    expect(colunasDoEditor(1100, true)).toBe(1);
  });

  it('opção nova no menu tem identificador único', () => {
    const menu = modeloInstalador().passos.find((p) => p.id === 'menu') as PassoMenu;
    const opcao = novaOpcao(menu);
    expect(menu.opcoes.some((o) => o.id === opcao.id)).toBe(false);
    expect(opcao).toMatchObject({ rotulo: '', proximo: null });
  });
});

describe('aviso de alterações não salvas', () => {
  it('sem nada pendente, sai sem perguntar', () => {
    const confirmar = vi.fn(() => false);
    const desfazer = protegerSaida(() => null);
    expect(podeSair(confirmar)).toBe(true);
    expect(confirmar).not.toHaveBeenCalled();
    desfazer();
  });

  it('com pendência pergunta; recusar fica na tela', () => {
    const desfazer = protegerSaida(() => 'Há alterações não salvas.');
    expect(podeSair(() => false)).toBe(false);
    const confirmar = vi.fn(() => true);
    expect(podeSair(confirmar)).toBe(true);
    expect(confirmar).toHaveBeenCalledWith('Há alterações não salvas.');
    desfazer();
    expect(podeSair(() => false)).toBe(true);
  });
});

describe('modelo padrão do fluxo', () => {
  it('é publicável e leva o "Fazer orçamento" e o "Meus orçamentos" aos passos de orçamento', () => {
    const def = modeloInstalador();
    expect(validarDefinicao(def, [], ['PSD', 'PSCF30', 'PSCF50']).problemas).toEqual([]);
    const menu = def.passos.find((p) => p.id === 'menu') as PassoMenu;
    const destino = (rotulo: string) => def.passos.find((p) => p.id === menu.opcoes.find((o) => o.rotulo === rotulo)?.proximo)?.tipo;
    expect(destino('Consultar produto')).toBe('consulta_produto');
    expect(destino('Fazer orçamento')).toBe('orcamento');
    expect(destino('Meus orçamentos')).toBe('meus_orcamentos');
  });
});
