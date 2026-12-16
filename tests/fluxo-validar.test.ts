import { describe, expect, it } from 'vitest';
import type { Definicao, Passo } from '../lib/fluxo/tipos';
import { validarDefinicao } from '../lib/fluxo/validar';

function base(): Definicao {
  return {
    inicio: 'boas',
    passos: [
      { id: 'boas', nome: 'Boas-vindas', tipo: 'mensagem', texto: 'Olá {nome}!', proximo: 'hora' },
      { id: 'hora', nome: 'Horário', tipo: 'horario', dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '18:00', dentro: 'menu', fora: 'fim' },
      {
        id: 'menu',
        nome: 'Menu',
        tipo: 'menu',
        texto: 'Escolha:',
        opcoes: [
          { id: 'o1', rotulo: 'Orçamento', proximo: 'itens' },
          { id: 'o2', rotulo: 'Sair', proximo: 'fim' },
        ],
      },
      { id: 'itens', nome: 'Itens', tipo: 'pergunta', texto: 'Quais itens?', variavel: 'itens', proximo: 'vend' },
      { id: 'vend', nome: 'Vendedor', tipo: 'transferir', destino: { tipo: 'departamento', departamentoId: 7 } },
      { id: 'fim', nome: 'Fim', tipo: 'encerrar', texto: 'Até logo!' },
    ],
  };
}

function com(id: string, mudanca: Partial<Passo> | Record<string, unknown>): Definicao {
  const d = base();
  d.passos = d.passos.map((p) => (p.id === id ? ({ ...p, ...mudanca } as Passo) : p));
  return d;
}

const problemas = (d: unknown) => validarDefinicao(d, [7]).problemas;

describe('validarDefinicao', () => {
  it('fluxo correto não tem problemas e devolve a definição', () => {
    const r = validarDefinicao(base(), [7]);
    expect(r.problemas).toEqual([]);
    expect(r.definicao).toEqual(base());
  });

  it('estrutura inválida', () => {
    expect(problemas('x')).toEqual(['Definição inválida.']);
    expect(problemas({ inicio: 'a' })).toEqual(['Definição inválida.']);
    expect(validarDefinicao(null, []).definicao).toBeNull();
  });

  it('passo inicial inexistente', () => {
    expect(problemas({ ...base(), inicio: 'nada' })).toContain('O passo inicial não existe.');
  });

  it('identificador repetido', () => {
    const d = base();
    d.passos.push({ id: 'fim', nome: 'Outro fim', tipo: 'encerrar', texto: 'x' });
    expect(problemas(d)).toContain('Há dois passos com o identificador "fim".');
  });

  it('próximo passo inexistente ou não escolhido', () => {
    expect(problemas(com('boas', { proximo: 'sumiu' }))).toContain('"Boas-vindas": o próximo passo não existe.');
    expect(problemas(com('boas', { proximo: null }))).toContain('"Boas-vindas": escolha o próximo passo.');
  });

  it('textos vazios', () => {
    expect(problemas(com('boas', { texto: '  ' }))).toContain('"Boas-vindas": o texto está vazio.');
    expect(problemas(com('fim', { texto: '' }))).toContain('"Fim": o texto está vazio.');
  });

  it('menu precisa de 1 a 9 opções, com texto e destino', () => {
    expect(problemas(com('menu', { opcoes: [] }))).toContain('"Menu": o menu precisa ter de 1 a 9 opções.');
    const dez = Array.from({ length: 10 }, (_, i) => ({ id: `o${i}`, rotulo: `Op ${i}`, proximo: 'fim' }));
    expect(problemas(com('menu', { opcoes: dez }))).toContain('"Menu": o menu precisa ter de 1 a 9 opções.');
    expect(problemas(com('menu', { opcoes: [{ id: 'o1', rotulo: '', proximo: 'fim' }] }))).toContain('"Menu": a opção 1 está sem texto.');
    expect(problemas(com('menu', { opcoes: [{ id: 'o1', rotulo: 'A', proximo: 'x' }] }))).toContain(
      '"Menu": a opção 1 aponta para um passo que não existe.',
    );
    expect(problemas(com('menu', { opcoes: [{ id: 'o1', rotulo: 'A', proximo: null }] }))).toContain('"Menu": a opção 1 — escolha o próximo passo.');
  });

  it('nome da variável da pergunta', () => {
    expect(problemas(com('itens', { variavel: 'Itens Pedidos' }))).toContain(
      '"Itens": nome de variável inválido (use letras minúsculas, números e _).',
    );
    expect(problemas(com('itens', { variavel: 'nome' }))).toContain('"Itens": "nome", "vendedor" e "produto" são reservados; escolha outro nome de variável.');
  });

  it('departamento da transferência precisa existir', () => {
    expect(problemas(com('vend', { destino: { tipo: 'departamento', departamentoId: 99 } }))).toContain(
      '"Vendedor": o departamento escolhido não existe.',
    );
    expect(problemas(com('vend', { destino: { tipo: 'vendedor' } }))).toEqual([]);
    expect(problemas(com('vend', { destino: { tipo: 'padrao' } }))).toEqual([]);
  });

  it('horário válido', () => {
    expect(problemas(com('hora', { inicio: '25:00' }))).toContain('"Horário": horário inválido.');
    expect(problemas(com('hora', { inicio: '18:00', fim: '08:00' }))).toContain('"Horário": o horário de início deve ser antes do fim.');
    expect(problemas(com('hora', { dias: [] }))).toContain('"Horário": escolha pelo menos um dia.');
    expect(problemas(com('hora', { dias: [7] }))).toContain('"Horário": escolha pelo menos um dia.');
  });

  it('caminho que se repete sem esperar resposta', () => {
    const d = com('boas', { proximo: 'hora' });
    d.passos = d.passos.map((p) => (p.id === 'hora' ? { ...p, dentro: 'boas' } : p)) as Passo[];
    expect(problemas(d)).toContain('Há um caminho que se repete sem esperar resposta: Boas-vindas → Horário → Boas-vindas.');
  });

  it('passo de onde o instalador não chega a um atendente nem a um encerramento', () => {
    const preso = (nome: string) => `"${nome}": daqui o instalador não chega a um passo Transferir ou Encerrar (ficaria preso no bot).`;
    // pergunta ↔ mensagem: qualquer resposta é aceita e o caminho nunca termina
    const laco: Definicao = {
      inicio: 'q',
      passos: [
        { id: 'q', nome: 'Pergunta', tipo: 'pergunta', texto: 'Diga algo', variavel: 'algo', proximo: 'm' },
        { id: 'm', nome: 'Eco', tipo: 'mensagem', texto: 'Anotado.', proximo: 'q' },
      ],
    };
    expect(problemas(laco)).toEqual([preso('Pergunta'), preso('Eco')]);
    // menu cujas opções só voltam para ele mesmo
    expect(problemas(com('menu', { opcoes: [{ id: 'o1', rotulo: 'De novo', proximo: 'menu' }] }))).toEqual([preso('Menu')]);
  });

  it('tipo desconhecido', () => {
    const d = base();
    (d.passos as unknown[]).push({ id: 'x', nome: 'Estranho', tipo: 'robo' });
    expect(problemas(d)).toContain('"Estranho": tipo de passo desconhecido.');
  });
});

describe('passos de orçamento (Plano 5)', () => {
  const def = (orc: Record<string, unknown> = {}): Definicao => ({
    inicio: 'menu',
    passos: [
      {
        id: 'menu',
        nome: 'Menu',
        tipo: 'menu',
        texto: 'Como posso ajudar?',
        opcoes: [
          { id: 'o1', rotulo: 'Fazer orçamento', proximo: 'orc' },
          { id: 'o2', rotulo: 'Meus orçamentos', proximo: 'meus' },
        ],
      },
      { id: 'orc', nome: 'Orçamento', tipo: 'orcamento', tabela: 'PSD', proximo: 'fim', ...orc } as Passo,
      { id: 'meus', nome: 'Meus orçamentos', tipo: 'meus_orcamentos', proximo: 'fim' },
      { id: 'fim', nome: 'Fim', tipo: 'encerrar', texto: 'Obrigado!' },
    ],
  });

  it('orçamento e meus orçamentos são publicáveis', () => {
    expect(validarDefinicao(def(), [], ['PSD']).problemas).toEqual([]);
  });

  it('tabela de preço que não existe na integração impede a publicação', () => {
    expect(validarDefinicao(def({ tabela: 'XYZ' }), [], ['PSD']).problemas).toContain('"Orçamento": a tabela de preço "XYZ" não existe na integração com o ERP.');
  });

  it('sem próximo passo', () => {
    expect(validarDefinicao(def({ proximo: null }), [], ['PSD']).problemas).toContain('"Orçamento": escolha o próximo passo.');
  });
});
