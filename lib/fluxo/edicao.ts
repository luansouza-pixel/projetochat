import type { Definicao, OpcaoMenu, Passo, PassoMenu, TipoPasso } from './tipos';
import { proximosDe } from './validar';

// Operações da tela do editor sobre o rascunho (funções puras: devolvem uma definição nova).

export const NOMES_TIPO: Record<TipoPasso, string> = {
  mensagem: 'Mensagem',
  menu: 'Menu',
  pergunta: 'Pergunta',
  consulta_produto: 'Consulta de produto',
  assistente: 'Assistente de IA',
  orcamento: 'Orçamento',
  meus_orcamentos: 'Meus orçamentos',
  transferir: 'Transferir',
  horario: 'Horário',
  encerrar: 'Encerrar',
};

export const DESCRICOES_TIPO: Record<TipoPasso, string> = {
  mensagem: 'Envia um texto e segue para o próximo passo',
  menu: 'Mostra opções numeradas e espera a escolha',
  pergunta: 'Pergunta e guarda a resposta numa variável',
  consulta_produto: 'Busca no ERP: preço da tabela escolhida e disponível',
  assistente: 'Entende texto livre e busca o produto (liga por número)',
  orcamento: 'Monta o orçamento, grava no Sankhya e envia o PDF',
  meus_orcamentos: 'Últimos orçamentos do instalador: reenviar PDF ou fechar pedido',
  transferir: 'Passa a conversa para a equipe',
  horario: 'Segue um caminho dentro do horário e outro fora',
  encerrar: 'Envia um texto e encerra a conversa',
};

function unico(base: string, usados: Set<string>, separador: string): string {
  if (!usados.has(base)) return base;
  for (let n = 2; ; n++) if (!usados.has(`${base}${separador}${n}`)) return `${base}${separador}${n}`;
}

export function novoPasso(tipo: TipoPasso, existentes: Passo[]): Passo {
  const id = unico(tipo, new Set(existentes.map((p) => p.id)), '_');
  const nome = unico(NOMES_TIPO[tipo], new Set(existentes.map((p) => p.nome)), ' ');
  switch (tipo) {
    case 'mensagem':
      return { id, nome, tipo, texto: '', proximo: null };
    case 'menu':
      return { id, nome, tipo, texto: '', opcoes: [{ id: 'o1', rotulo: '', proximo: null }] };
    case 'pergunta': {
      const variaveis = new Set(existentes.flatMap((p) => (p.tipo === 'pergunta' ? [p.variavel] : [])));
      return { id, nome, tipo, texto: '', variavel: unico('resposta', variaveis, '_'), proximo: null };
    }
    case 'consulta_produto':
      return { id, nome, tipo, texto: 'Digite o código ou o nome do produto:', tabela: 'PSD', proximo: null };
    case 'assistente':
      return { id, nome, tipo, texto: 'Oi, {nome}! Me diga o produto que você procura.', tabela: 'PSD', proximo: null, desligado: null };
    case 'orcamento':
      return { id, nome, tipo, tabela: 'PSD', proximo: null };
    case 'meus_orcamentos':
      return { id, nome, tipo, proximo: null };
    case 'transferir':
      return { id, nome, tipo, destino: { tipo: 'padrao' } };
    case 'horario':
      return { id, nome, tipo, dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '18:00', dentro: null, fora: null };
    case 'encerrar':
      return { id, nome, tipo, texto: '' };
  }
}

export function novaOpcao(menu: PassoMenu): OpcaoMenu {
  return { id: unico('o1', new Set(menu.opcoes.map((o) => o.id)), '_'), rotulo: '', proximo: null };
}

/** Passos para onde este pode seguir */
export const destinosDe = proximosDe;

/**
 * Quantas colunas cabem na tela do editor (lista de passos, edição do passo, simulador) pela largura
 * disponível, em px. Com menos espaço o simulador desce para baixo da edição; no fim, tudo empilha.
 */
export function colunasDoEditor(largura: number, celular: boolean): 1 | 2 | 3 {
  if (celular) return 1;
  if (largura >= 900) return 3;
  if (largura >= 560) return 2;
  return 1;
}

/** Nomes dos outros passos que seguem para este */
export function referenciasPara(def: Definicao, id: string): string[] {
  return def.passos.filter((p) => p.id !== id && destinosDe(p).includes(id)).map((p) => p.nome || p.id);
}

/** Remove o passo; quem apontava para ele fica sem destino (a publicação acusa até alguém escolher outro) */
export function removerPasso(def: Definicao, id: string): Definicao {
  const limpar = (alvo: string | null) => (alvo === id ? null : alvo);
  const passos = def.passos
    .filter((p) => p.id !== id)
    .map((p): Passo => {
      switch (p.tipo) {
        case 'mensagem':
        case 'pergunta':
        case 'orcamento':
        case 'meus_orcamentos':
          return { ...p, proximo: limpar(p.proximo) };
        case 'consulta_produto':
          return { ...p, proximo: limpar(p.proximo), orcamento: p.orcamento ? limpar(p.orcamento) : p.orcamento };
        case 'assistente':
          return { ...p, proximo: limpar(p.proximo), desligado: limpar(p.desligado), orcamento: p.orcamento ? limpar(p.orcamento) : p.orcamento };
        case 'menu':
          return { ...p, opcoes: p.opcoes.map((o) => ({ ...o, proximo: limpar(o.proximo) })) };
        case 'horario':
          return { ...p, dentro: limpar(p.dentro), fora: limpar(p.fora) };
        default:
          return p;
      }
    });
  return { inicio: def.inicio === id ? '' : def.inicio, passos };
}

export function moverPasso(def: Definicao, id: string, direcao: -1 | 1): Definicao {
  const i = def.passos.findIndex((p) => p.id === id);
  const j = i + direcao;
  if (i < 0 || j < 0 || j >= def.passos.length) return def;
  const passos = [...def.passos];
  [passos[i], passos[j]] = [passos[j], passos[i]];
  return { ...def, passos };
}

export function trocarPasso(def: Definicao, passo: Passo): Definicao {
  return { ...def, passos: def.passos.map((p) => (p.id === passo.id ? passo : p)) };
}
