import type { Definicao, DestinoTransferencia, EstadoFluxo, Passo, PassoConsultaProduto, PassoMenu } from './tipos';

// Motor do fluxo do bot. Função pura: a mesma roda nas conversas do WhatsApp (lib/fluxo/executar.ts)
// e no simulador da tela, no navegador.

export const TEMPO_LIMITE_MS = 30 * 60 * 1000;
export const MAX_PASSOS_AUTOMATICOS = 20;
export const TEXTO_INVALIDO = 'Não entendi. Responda com o número de uma das opções.';
export const TEXTO_RESPOSTA_VAZIA = 'Não entendi. Responda com uma mensagem de texto.';
export const TEXTO_CHAMANDO_ATENDENTE = 'Vou chamar um atendente para te ajudar.';
export const TEXTO_CONSULTA_INDISPONIVEL = 'O sistema de consulta de produtos está indisponível no momento.';
export const TEXTO_VOLTAR_MENU = 'Digite *menu* para voltar ao início.';
const FUSO = 'America/Sao_Paulo';

/** consultar = quem chamou busca no ERP e devolve o resultado em continuarAposConsulta (o motor é síncrono) */
export type AcaoFluxo =
  | { tipo: 'transferir'; destino: DestinoTransferencia }
  | { tipo: 'encerrar' }
  | { tipo: 'consultar'; busca: string; tabela: string };
/** Resultado da consulta ao ERP: o texto já formatado, ou falha (ERP fora do ar / integração desligada) */
export type ResultadoConsultaFluxo = { texto: string; encontrou: boolean } | { falhou: true };
export type ResultadoFluxo = { estado: EstadoFluxo; saidas: string[]; acao?: AcaoFluxo };
export type ContextoFluxo = { fluxoId: number; versao: number; agora: Date; nome: string; vendedor: string | null };

/** minúsculas, sem acentos e sem espaços sobrando */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Troca {nome}, {vendedor} e {variavel} pelos valores; o que não existir fica vazio */
export function preencherTexto(texto: string, variaveis: Record<string, string>, ctx: Pick<ContextoFluxo, 'nome' | 'vendedor'>): string {
  return texto.replace(/\{([a-z_][a-z0-9_]*)\}/g, (_, chave: string) => {
    if (chave === 'nome') return ctx.nome;
    if (chave === 'vendedor') return ctx.vendedor ?? '';
    return variaveis[chave] ?? '';
  });
}

export function textoDoMenu(p: PassoMenu, preencher: (t: string) => string): string {
  return `${preencher(p.texto)}\n\n${p.opcoes.map((o, i) => `${i + 1} - ${o.rotulo}`).join('\n')}`;
}

/** Dia da semana (0 = domingo) e 'HH:MM' em Brasília */
function agoraEmBrasilia(agora: Date): { dia: number; hora: string } {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: FUSO, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(agora);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '';
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(valor('weekday'));
  return { dia, hora: `${valor('hour')}:${valor('minute')}` };
}

/** Anda pelos passos a partir de um id, acumulando as saídas, até um que espera resposta ou termina */
function criarExecucao(definicao: Definicao, novo: EstadoFluxo, ctx: ContextoFluxo, saidas: string[]) {
  const passos = new Map<string, Passo>(definicao.passos.map((p) => [p.id, p]));
  const preencher = (t: string) => preencherTexto(t, novo.variaveis, ctx);

  const chamarAtendente = (): ResultadoFluxo => {
    saidas.push(TEXTO_CHAMANDO_ATENDENTE);
    novo.passo = null;
    return { estado: novo, saidas, acao: { tipo: 'transferir', destino: { tipo: 'padrao' } } };
  };

  const executarDesde = (inicio: string | null): ResultadoFluxo => {
    let id = inicio;
    let automaticos = 0;
    novo.erros = 0;
    for (;;) {
      const p = id ? passos.get(id) : undefined;
      if (!p) return chamarAtendente();
      // Passos que andam sozinhos têm limite: um caminho que se repete pararia aqui
      if ((p.tipo === 'mensagem' || p.tipo === 'horario') && ++automaticos > MAX_PASSOS_AUTOMATICOS) return chamarAtendente();
      switch (p.tipo) {
        case 'mensagem':
          saidas.push(preencher(p.texto));
          id = p.proximo;
          continue;
        case 'horario': {
          const { dia, hora } = agoraEmBrasilia(ctx.agora);
          id = p.dias.includes(dia) && hora >= p.inicio && hora < p.fim ? p.dentro : p.fora;
          continue;
        }
        case 'menu':
          saidas.push(textoDoMenu(p, preencher));
          novo.passo = p.id;
          return { estado: novo, saidas };
        case 'pergunta':
        case 'consulta_produto':
          saidas.push(preencher(p.texto));
          novo.passo = p.id;
          return { estado: novo, saidas };
        case 'transferir':
          if (p.texto?.trim()) saidas.push(preencher(p.texto));
          novo.passo = null;
          return { estado: novo, saidas, acao: { tipo: 'transferir', destino: p.destino } };
        case 'encerrar':
          saidas.push(preencher(p.texto));
          novo.passo = null;
          return { estado: novo, saidas, acao: { tipo: 'encerrar' } };
      }
    }
    return chamarAtendente();
  };

  return { passos, preencher, chamarAtendente, executarDesde };
}

export function avancar(definicao: Definicao, estado: EstadoFluxo | null, entrada: { texto?: string }, ctx: ContextoFluxo): ResultadoFluxo {
  const passos = new Map<string, Passo>(definicao.passos.map((p) => [p.id, p]));
  const texto = (entrada.texto ?? '').trim();
  const atualizadoEm = ctx.agora.toISOString();
  const saidas: string[] = [];

  const expirado = estado ? ctx.agora.getTime() - new Date(estado.atualizadoEm).getTime() > TEMPO_LIMITE_MS : true;
  const atual = estado?.passo ? passos.get(estado.passo) : undefined;
  const recomecar =
    !estado || !atual || expirado || estado.fluxoId !== ctx.fluxoId || estado.versao !== ctx.versao || normalizar(texto) === 'menu';

  const novo: EstadoFluxo = recomecar
    ? { fluxoId: ctx.fluxoId, versao: ctx.versao, passo: null, variaveis: {}, erros: 0, atualizadoEm }
    : { ...estado!, variaveis: { ...estado!.variaveis }, atualizadoEm };
  const { preencher, chamarAtendente, executarDesde } = criarExecucao(definicao, novo, ctx, saidas);

  if (recomecar) return executarDesde(definicao.inicio);

  const invalida = (repetir: string): ResultadoFluxo => {
    novo.erros += 1;
    if (novo.erros >= 2) return chamarAtendente();
    saidas.push(repetir);
    return { estado: novo, saidas };
  };

  if (atual!.tipo === 'menu') {
    const menu = atual as PassoMenu;
    const escolhido = normalizar(texto);
    const indice = /^\d$/.test(escolhido) ? Number(escolhido) - 1 : menu.opcoes.findIndex((o) => normalizar(o.rotulo) === escolhido);
    const opcao = menu.opcoes[indice];
    if (!opcao) return invalida(`${TEXTO_INVALIDO}\n\n${textoDoMenu(menu, preencher)}`);
    return executarDesde(opcao.proximo);
  }

  if (atual!.tipo === 'pergunta') {
    if (!texto) return invalida(`${TEXTO_RESPOSTA_VAZIA}\n\n${preencher(atual!.texto)}`);
    novo.variaveis[atual!.variavel] = texto;
    return executarDesde(atual!.proximo);
  }

  if (atual!.tipo === 'consulta_produto') {
    if (!texto) return invalida(`${TEXTO_RESPOSTA_VAZIA}\n\n${preencher(atual!.texto)}`);
    const consulta = atual as PassoConsultaProduto;
    novo.variaveis.produto = texto;
    // Continua parado neste passo até quem chamou devolver o resultado em continuarAposConsulta
    return { estado: novo, saidas, acao: { tipo: 'consultar', busca: texto, tabela: consulta.tabela } };
  }

  // Estado parado num passo que não espera resposta (não acontece com fluxo publicado): recomeça
  return executarDesde(definicao.inicio);
}

/**
 * Segue o fluxo depois que quem chamou fez a consulta pedida pela ação 'consultar'.
 * Encontrou: manda o resultado e vai para o próximo passo. Não encontrou: avisa e espera outro texto
 * no mesmo passo. Falhou: avisa e passa para o departamento padrão.
 */
export function continuarAposConsulta(definicao: Definicao, estado: EstadoFluxo, resultado: ResultadoConsultaFluxo, ctx: ContextoFluxo): ResultadoFluxo {
  const novo: EstadoFluxo = { ...estado, variaveis: { ...estado.variaveis }, atualizadoEm: ctx.agora.toISOString() };
  const saidas: string[] = [];
  const { passos, chamarAtendente, executarDesde } = criarExecucao(definicao, novo, ctx, saidas);
  const passo = estado.passo ? passos.get(estado.passo) : undefined;
  if (!passo || passo.tipo !== 'consulta_produto') return executarDesde(definicao.inicio);

  if ('falhou' in resultado) {
    saidas.push(TEXTO_CONSULTA_INDISPONIVEL);
    return chamarAtendente();
  }
  if (!resultado.encontrou) {
    saidas.push(`${resultado.texto}\n\n${TEXTO_VOLTAR_MENU}`);
    novo.passo = passo.id;
    return { estado: novo, saidas };
  }
  saidas.push(resultado.texto);
  return executarDesde(passo.proximo);
}
