import { describe, expect, it } from 'vitest';
import { modeloInstalador } from '../lib/fluxo/modelo';
import { avancar, TEMPO_LIMITE_MS, TEXTO_CHAMANDO_ATENDENTE, TEXTO_INVALIDO, TEXTO_RESPOSTA_VAZIA } from '../lib/fluxo/motor';
import type { Definicao, EstadoFluxo } from '../lib/fluxo/tipos';
import { validarDefinicao } from '../lib/fluxo/validar';

// Quarta-feira 09/12/2026 10:00 em Brasília (UTC-3)
const QUARTA_10H = new Date('2026-12-09T13:00:00Z');

const DEF: Definicao = {
  inicio: 'boas',
  passos: [
    { id: 'boas', nome: 'Boas-vindas', tipo: 'mensagem', texto: 'Olá {nome}!', proximo: 'menu' },
    {
      id: 'menu',
      nome: 'Menu',
      tipo: 'menu',
      texto: 'Como posso ajudar?',
      opcoes: [
        { id: 'o1', rotulo: 'Orçamento', proximo: 'itens' },
        { id: 'o2', rotulo: 'Lojas', proximo: 'lojas' },
        { id: 'o3', rotulo: 'Sair', proximo: 'fim' },
      ],
    },
    { id: 'itens', nome: 'Itens', tipo: 'pergunta', texto: 'Quais itens, {nome}?', variavel: 'itens', proximo: 'vend' },
    { id: 'vend', nome: 'Vendedor', tipo: 'transferir', texto: 'Vou passar para {vendedor}.', destino: { tipo: 'vendedor' } },
    { id: 'lojas', nome: 'Lojas', tipo: 'mensagem', texto: 'Rua A, 10.', proximo: 'menu' },
    { id: 'fim', nome: 'Fim', tipo: 'encerrar', texto: 'Até logo!' },
  ],
};
const MENU = 'Como posso ajudar?\n\n1 - Orçamento\n2 - Lojas\n3 - Sair';

const ctx = (agora = QUARTA_10H, extra: Partial<Parameters<typeof avancar>[3]> = {}) => ({
  fluxoId: 1,
  versao: 2,
  agora,
  nome: 'João',
  vendedor: 'Carla' as string | null,
  ...extra,
});

/** Envia as mensagens em sequência e devolve o último resultado */
function conversa(textos: (string | undefined)[], def = DEF, contexto = ctx()) {
  let estado: EstadoFluxo | null = null;
  let r!: ReturnType<typeof avancar>;
  for (const texto of textos) {
    r = avancar(def, estado, { texto }, contexto);
    estado = r.estado;
  }
  return r;
}

describe('avancar', () => {
  it('primeira mensagem começa o fluxo sem ser tratada como resposta', () => {
    const r = conversa(['oi']);
    expect(r.saidas).toEqual(['Olá João!', MENU]);
    expect(r.estado).toMatchObject({ fluxoId: 1, versao: 2, passo: 'menu', erros: 0, variaveis: {} });
    expect(r.acao).toBeUndefined();
  });

  it('escolhe pelo número, responde a pergunta e transfere ao vendedor', () => {
    expect(conversa(['oi', '1']).saidas).toEqual(['Quais itens, João?']);
    const r = conversa(['oi', '1', '2 caixas de cabo']);
    expect(r.saidas).toEqual(['Vou passar para Carla.']);
    expect(r.acao).toEqual({ tipo: 'transferir', destino: { tipo: 'vendedor' } });
    expect(r.estado).toMatchObject({ passo: null, variaveis: { itens: '2 caixas de cabo' } });
  });

  it('escolhe pelo texto da opção, sem diferenciar maiúsculas e acentos', () => {
    expect(conversa(['oi', 'ORCAMENTO']).saidas).toEqual(['Quais itens, João?']);
    expect(conversa(['oi', ' orçamento ']).estado.passo).toBe('itens');
  });

  it('mensagem automática volta ao menu', () => {
    expect(conversa(['oi', '2']).saidas).toEqual(['Rua A, 10.', MENU]);
  });

  it('resposta inválida repete o menu; a segunda chama um atendente', () => {
    const uma = conversa(['oi', '9']);
    expect(uma.saidas).toEqual([`${TEXTO_INVALIDO}\n\n${MENU}`]);
    expect(uma.estado).toMatchObject({ passo: 'menu', erros: 1 });
    const duas = conversa(['oi', '9', 'hã?']);
    expect(duas.saidas).toEqual([TEXTO_CHAMANDO_ATENDENTE]);
    expect(duas.acao).toEqual({ tipo: 'transferir', destino: { tipo: 'padrao' } });
  });

  it('resposta válida zera as inválidas', () => {
    const r = conversa(['oi', '9', '2', '7']);
    expect(r.estado).toMatchObject({ passo: 'menu', erros: 1 });
    expect(r.acao).toBeUndefined();
  });

  it('pergunta sem texto (foto, áudio) é inválida e não grava variável', () => {
    const r = conversa(['oi', '1', undefined]);
    expect(r.saidas).toEqual([`${TEXTO_RESPOSTA_VAZIA}\n\nQuais itens, João?`]);
    expect(r.estado.variaveis).toEqual({});
  });

  it('"menu" volta ao início em qualquer passo', () => {
    const r = conversa(['oi', '1', 'Menu']);
    expect(r.saidas).toEqual(['Olá João!', MENU]);
    expect(r.estado.passo).toBe('menu');
  });

  it('encerrar', () => {
    const r = conversa(['oi', '3']);
    expect(r.saidas).toEqual(['Até logo!']);
    expect(r.acao).toEqual({ tipo: 'encerrar' });
  });

  it('parado há mais de 30 minutos recomeça; menos que isso continua', () => {
    const estado = conversa(['oi']).estado;
    const depois = (ms: number) => avancar(DEF, estado, { texto: '1' }, ctx(new Date(QUARTA_10H.getTime() + ms)));
    expect(depois(TEMPO_LIMITE_MS + 60000).saidas).toEqual(['Olá João!', MENU]);
    expect(depois(TEMPO_LIMITE_MS - 60000).saidas).toEqual(['Quais itens, João?']);
  });

  it('fluxo republicado (versão nova) recomeça', () => {
    const estado = conversa(['oi']).estado;
    expect(avancar(DEF, estado, { texto: '1' }, ctx(QUARTA_10H, { versao: 3 })).saidas).toEqual(['Olá João!', MENU]);
  });

  it('sem vendedor no cadastro, {vendedor} fica vazio', () => {
    const r = conversa(['oi', '1', 'x'], DEF, ctx(QUARTA_10H, { vendedor: null }));
    expect(r.saidas).toEqual(['Vou passar para .']);
  });

  describe('horário de atendimento (Brasília)', () => {
    const def: Definicao = {
      inicio: 'h',
      passos: [
        { id: 'h', nome: 'Horário', tipo: 'horario', dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '18:00', dentro: 'd', fora: 'f' },
        { id: 'd', nome: 'Dentro', tipo: 'encerrar', texto: 'dentro' },
        { id: 'f', nome: 'Fora', tipo: 'encerrar', texto: 'fora' },
      ],
    };
    const em = (iso: string) => avancar(def, null, { texto: 'oi' }, ctx(new Date(iso))).saidas;

    it('sexta 17:59 está dentro; 18:00 está fora', () => {
      expect(em('2026-12-11T20:59:00Z')).toEqual(['dentro']);
      expect(em('2026-12-11T21:00:00Z')).toEqual(['fora']);
    });
    it('domingo está fora; segunda 08:00 está dentro', () => {
      expect(em('2026-12-13T15:00:00Z')).toEqual(['fora']);
      expect(em('2026-12-14T11:00:00Z')).toEqual(['dentro']);
    });
  });

  it('caminho que se repete sem resposta para e chama um atendente', () => {
    const def: Definicao = {
      inicio: 'a',
      passos: [
        { id: 'a', nome: 'A', tipo: 'mensagem', texto: 'a', proximo: 'b' },
        { id: 'b', nome: 'B', tipo: 'mensagem', texto: 'b', proximo: 'a' },
      ],
    };
    const r = avancar(def, null, { texto: 'oi' }, ctx());
    expect(r.saidas.length).toBeLessThanOrEqual(21);
    expect(r.saidas.at(-1)).toBe(TEXTO_CHAMANDO_ATENDENTE);
    expect(r.acao).toEqual({ tipo: 'transferir', destino: { tipo: 'padrao' } });
  });

  it('passo inexistente (fluxo quebrado) chama um atendente', () => {
    const def: Definicao = { inicio: 'a', passos: [{ id: 'a', nome: 'A', tipo: 'mensagem', texto: 'a', proximo: 'sumiu' }] };
    const r = avancar(def, null, { texto: 'oi' }, ctx());
    expect(r.saidas).toEqual(['a', TEXTO_CHAMANDO_ATENDENTE]);
    expect(r.acao).toEqual({ tipo: 'transferir', destino: { tipo: 'padrao' } });
  });
});

describe('modelo do instalador', () => {
  const modelo = modeloInstalador();

  it('é válido para publicar', () => {
    expect(validarDefinicao(modelo, [1]).problemas).toEqual([]);
  });

  it('no horário: boas-vindas, menu, consulta, orçamento, meus orçamentos e vendedor', () => {
    const inicio = conversa(['oi'], modelo);
    expect(inicio.saidas).toHaveLength(2);
    expect(inicio.saidas[0]).toContain('João');
    expect(inicio.saidas[1]).toMatch(/\n\n1 - Consultar produto\n2 - Fazer orçamento\n3 - Meus orçamentos\n4 - Falar com vendedor\n5 - Lojas e horário$/);
    expect(conversa(['oi', '1'], modelo).saidas).toEqual(['Digite o código ou o nome do produto:']);
    expect(conversa(['oi', '1', 'cabo'], modelo).acao).toEqual({ tipo: 'consultar', busca: 'cabo', tabela: 'PSD' });
    expect(conversa(['oi', '2'], modelo).acao).toEqual({ tipo: 'orcamento', passo: 'orcamento' });
    expect(conversa(['oi', '3'], modelo).acao).toEqual({ tipo: 'orcamento', passo: 'meus_orcamentos' });
    expect(conversa(['oi', '4'], modelo).acao).toEqual({ tipo: 'transferir', destino: { tipo: 'vendedor' } });
  });

  it('"Lojas e horário" responde e volta ao menu', () => {
    const r = conversa(['oi', '5'], modelo);
    expect(r.saidas).toHaveLength(2);
    expect(r.saidas[1]).toContain('2 - Fazer orçamento');
    expect(r.estado.passo).toBe(conversa(['oi'], modelo).estado.passo);
  });

  it('sábado 10:00 está no horário; sábado 13:00 e domingo avisam e vão para o departamento padrão', () => {
    const em = (iso: string) => avancar(modelo, null, { texto: 'oi' }, ctx(new Date(iso)));
    expect(em('2026-12-12T13:00:00Z').saidas[1]).toContain('2 - Fazer orçamento');
    for (const iso of ['2026-12-12T16:00:00Z', '2026-12-13T13:00:00Z']) {
      const r = em(iso);
      expect(r.saidas.at(-1)).toContain('fora do horário');
      expect(r.acao).toEqual({ tipo: 'transferir', destino: { tipo: 'padrao' } });
    }
  });
});