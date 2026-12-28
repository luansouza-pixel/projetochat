import type { Definicao, DestinoTransferencia, EstadoFluxo, Intencao, Passo, PassoAssistente, PassoConsultaProduto, PassoMenu, ProdutoConsulta } from './tipos';

// Motor do fluxo do bot. Função pura: a mesma roda nas conversas do WhatsApp (lib/fluxo/executar.ts)
// e no simulador da tela, no navegador.

export const TEMPO_LIMITE_MS = 30 * 60 * 1000;
export const MAX_PASSOS_AUTOMATICOS = 20;
export const TEXTO_INVALIDO = 'Não entendi. Responda com o número de uma das opções.';
export const TEXTO_RESPOSTA_VAZIA = 'Não entendi. Responda com uma mensagem de texto.';
export const TEXTO_CHAMANDO_ATENDENTE = 'Vou chamar um atendente para te ajudar.';
export const TEXTO_CONSULTA_INDISPONIVEL = 'O sistema de consulta de produtos está indisponível no momento.';
export const TEXTO_VOLTAR_MENU = 'Digite *menu* para voltar ao início.';
export const TEXTO_ATENDENTE_OU_MENU = 'Digite *atendente* para falar com uma pessoa ou *menu* para voltar ao início.';
export const TEXTO_RODAPE_LISTA = 'Responda com o número ou faça outra busca.';
export const TEXTO_ASSISTENTE_AJUDA = 'Me diga o código ou o nome do produto que você procura. Para falar com uma pessoa, digite *atendente*.';
export const TEXTO_ASSISTENTE_NAO_ENTENDI = 'Não entendi. Escreva o código ou o nome do produto, ou digite *atendente* para falar com uma pessoa.';
export const TEXTO_ASSISTENTE_SO_TEXTO = 'Por enquanto só entendo mensagens escritas. Escreva o código ou o nome do produto.';
/** Mensagens do cliente guardadas como contexto do assistente */
const MAX_FALAS = 5;
const MAX_TEXTO_FALA = 500;
/** Mídia sem legenda chega como marcador ("[imagem]", "[localização] Obra") */
const SO_MIDIA = /^\[(imagem|áudio|vídeo|documento|figurinha|localização)\]/;
const FUSO = 'America/Sao_Paulo';

/** consultar = quem chamou busca no ERP e devolve o resultado em continuarAposConsulta (o motor é síncrono) */
/** interpretar = quem chamou pergunta à IA o que o cliente quer e devolve em continuarAposInterpretacao */
/** orcamento = quem chamou conduz o passo de orçamento (lib/orcamento/conversa.ts) e devolve o fim em continuarAposOrcamento */
export type AcaoFluxo =
  | { tipo: 'transferir'; destino: DestinoTransferencia; nota?: string }
  | { tipo: 'encerrar' }
  | { tipo: 'consultar'; busca: string; tabela: string }
  | { tipo: 'interpretar'; falas: string[] }
  | { tipo: 'orcamento'; passo: string; texto?: string };

/** Como o passo de orçamento terminou: segue o fluxo, volta ao início ou passa ao vendedor com uma nota interna */
export type FimOrcamento = 'proximo' | 'menu' | { transferir: string };
/**
 * Resultado da consulta ao ERP: o texto já formatado e os produtos (para a lista e o detalhe),
 * ou falha (ERP fora do ar / integração desligada)
 */
export type ResultadoConsultaFluxo = { texto: string; encontrou: boolean; produtos?: ProdutoConsulta[] } | { falhou: true };
export type ResultadoFluxo = { estado: EstadoFluxo; saidas: string[]; acao?: AcaoFluxo };
export type ContextoFluxo = { fluxoId: number; versao: number; agora: Date; nome: string; vendedor: string | null; /** Assistente de IA ligado para este número */ assistente?: boolean };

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

/** Opções depois do detalhe de um produto. A numeração não muda quando "Adicionar ao orçamento" não aparece. */
export function textoOpcoesProduto(comOrcamento: boolean): string {
  return ['O que deseja fazer?', ...(comOrcamento ? ['1. Adicionar ao orçamento'] : []), '2. Nova consulta', '3. Menu'].join('\n');
}

export function textoListaProdutos(produtos: ProdutoConsulta[]): string {
  return `Encontrei ${produtos.length} produtos:\n\n${produtos.map((p, i) => `${i + 1}. ${p.codigo} - ${p.nome}`).join('\n')}\n\n${TEXTO_RODAPE_LISTA}`;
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
    delete novo.assistente;
    return { estado: novo, saidas, acao: { tipo: 'transferir', destino: { tipo: 'padrao' } } };
  };

  const executarDesde = (inicio: string | null): ResultadoFluxo => {
    let id = inicio;
    let automaticos = 0;
    novo.erros = 0;
    delete novo.consulta;
    delete novo.orcamento;
    delete novo.assistente;
    for (;;) {
      const p = id ? passos.get(id) : undefined;
      if (!p) return chamarAtendente();
      // Passos que andam sozinhos têm limite: um caminho que se repete pararia aqui
      if ((p.tipo === 'mensagem' || p.tipo === 'horario' || (p.tipo === 'assistente' && !ctx.assistente)) && ++automaticos > MAX_PASSOS_AUTOMATICOS) return chamarAtendente();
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
        case 'assistente':
          if (!ctx.assistente) {
            id = p.desligado;
            continue;
          }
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
        case 'orcamento':
        case 'meus_orcamentos':
          // O passo é conduzido fora do motor (banco e ERP); fica parado nele até terminar
          novo.passo = p.id;
          return { estado: novo, saidas, acao: { tipo: 'orcamento', passo: p.id } };
        default:
          // Tipo que este motor não conhece (fluxo gravado por versão mais nova): equipe assume
          return chamarAtendente();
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

  /** Lista ou detalhe na tela: o número escolhe. null = não há escolha a fazer, é uma mensagem nova. */
  const escolherProduto = (passo: PassoConsultaProduto | PassoAssistente, numero: number | null): ResultadoFluxo | null => {
    const comOrcamento = Boolean(passo.orcamento);
    const anterior = novo.consulta;
    if (!anterior || numero === null) return null;
    // Detalhe na tela: espera uma das opções
    if (anterior.escolhido) {
      if (numero === 1 && comOrcamento) {
        novo.variaveis.produtoEscolhido = anterior.escolhido;
        return executarDesde(passo.orcamento!);
      }
      if (numero === 2) return executarDesde(passo.id);
      if (numero === 3) return executarDesde(passo.proximo);
      return invalida(`${TEXTO_INVALIDO}\n\n${textoOpcoesProduto(comOrcamento)}`);
    }
    const escolhido = anterior.produtos[numero - 1];
    if (!escolhido) return invalida(`${TEXTO_INVALIDO}\n\n${textoListaProdutos(anterior.produtos)}`);
    novo.consulta = { produtos: anterior.produtos, escolhido: escolhido.codigo };
    novo.erros = 0;
    saidas.push(`${escolhido.detalhe}\n\n${textoOpcoesProduto(comOrcamento)}`);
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
    // Texto que não é um número curto é outra busca (código tem mais dígitos)
    const escolha = escolherProduto(consulta, /^\d{1,2}$/.test(texto) ? Number(texto) : null);
    if (escolha) return escolha;

    delete novo.consulta;
    novo.variaveis.produto = texto;
    // Continua parado neste passo até quem chamou devolver o resultado em continuarAposConsulta
    return { estado: novo, saidas, acao: { tipo: 'consultar', busca: texto, tabela: consulta.tabela } };
  }

  if (atual!.tipo === 'assistente') {
    const passo = atual as PassoAssistente;
    // Desligado para este número no meio da conversa
    if (!ctx.assistente) return executarDesde(passo.desligado);
    if (!texto || SO_MIDIA.test(texto)) return invalida(TEXTO_ASSISTENTE_SO_TEXTO);
    const limpo = normalizar(texto);
    if (/^atendente[^a-z0-9]*$/.test(limpo)) return chamarAtendente();
    const numero = /^(?:(?:o|a|n|item|numero|opcao) )?(\d{1,2})$/.exec(limpo)?.[1];
    const escolha = escolherProduto(passo, numero ? Number(numero) : null);
    if (escolha) return escolha;
    const falas = [...(novo.assistente?.falas ?? []), texto.slice(0, MAX_TEXTO_FALA)].slice(-MAX_FALAS);
    novo.assistente = { falas };
    return { estado: novo, saidas, acao: { tipo: 'interpretar', falas } };
  }

  if (atual!.tipo === 'orcamento' || atual!.tipo === 'meus_orcamentos') {
    return { estado: novo, saidas, acao: { tipo: 'orcamento', passo: atual!.id, texto } };
  }

  // Estado parado num passo que não espera resposta (não acontece com fluxo publicado): recomeça
  return executarDesde(definicao.inicio);
}

/** Segue o fluxo depois que a IA (ou o modo simples) disse o que o cliente quer. Só o sistema escreve a resposta. */
export function continuarAposInterpretacao(definicao: Definicao, estado: EstadoFluxo, intencao: Intencao, ctx: ContextoFluxo): ResultadoFluxo {
  const novo: EstadoFluxo = { ...estado, variaveis: { ...estado.variaveis }, atualizadoEm: ctx.agora.toISOString() };
  const saidas: string[] = [];
  const { passos, chamarAtendente, executarDesde } = criarExecucao(definicao, novo, ctx, saidas);
  const passo = estado.passo ? passos.get(estado.passo) : undefined;
  if (!passo || passo.tipo !== 'assistente') return executarDesde(definicao.inicio);

  if (intencao.tipo === 'nao_entendi') {
    novo.erros += 1;
    if (novo.erros >= 2) return chamarAtendente();
    saidas.push(TEXTO_ASSISTENTE_NAO_ENTENDI);
    return { estado: novo, saidas };
  }
  novo.erros = 0;
  switch (intencao.tipo) {
    case 'buscar':
      delete novo.consulta;
      novo.variaveis.produto = intencao.busca;
      return { estado: novo, saidas, acao: { tipo: 'consultar', busca: intencao.busca, tabela: passo.tabela } };
    case 'orcamento':
      return passo.orcamento ? executarDesde(passo.orcamento) : chamarAtendente();
    case 'atendente':
      return chamarAtendente();
    case 'saudacao':
      saidas.push(TEXTO_ASSISTENTE_AJUDA);
      return { estado: novo, saidas };
  }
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
  if (!passo || (passo.tipo !== 'consulta_produto' && passo.tipo !== 'assistente')) return executarDesde(definicao.inicio);

  if ('falhou' in resultado) {
    saidas.push(TEXTO_CONSULTA_INDISPONIVEL);
    return chamarAtendente();
  }
  if (!resultado.encontrou) {
    saidas.push(`${resultado.texto}\n\n${passo.tipo === 'assistente' ? TEXTO_ATENDENTE_OU_MENU : TEXTO_VOLTAR_MENU}`);
    delete novo.consulta;
    novo.passo = passo.id;
    return { estado: novo, saidas };
  }
  const produtos = resultado.produtos;
  // Sem a lista de produtos (quem chamou não mandou): mostra o texto e segue, como antes
  if (!produtos?.length) {
    saidas.push(resultado.texto);
    return executarDesde(passo.proximo);
  }
  novo.passo = passo.id;
  novo.erros = 0;
  if (produtos.length === 1) {
    novo.consulta = { produtos, escolhido: produtos[0].codigo };
    saidas.push(`Encontrei este produto:\n\n${produtos[0].detalhe}\n\n${textoOpcoesProduto(Boolean(passo.orcamento))}`);
  } else {
    novo.consulta = { produtos };
    saidas.push(textoListaProdutos(produtos));
  }
  return { estado: novo, saidas };
}

/** Segue o fluxo depois que o passo de orçamento terminou (o vendedor do cadastro recebe as transferências) */
export function continuarAposOrcamento(definicao: Definicao, estado: EstadoFluxo, fim: FimOrcamento, ctx: ContextoFluxo): ResultadoFluxo {
  const novo: EstadoFluxo = { ...estado, variaveis: { ...estado.variaveis }, atualizadoEm: ctx.agora.toISOString() };
  delete novo.orcamento;
  const saidas: string[] = [];
  const { passos, executarDesde } = criarExecucao(definicao, novo, ctx, saidas);
  if (typeof fim === 'object') {
    novo.passo = null;
    return { estado: novo, saidas, acao: { tipo: 'transferir', destino: { tipo: 'vendedor' }, nota: fim.transferir } };
  }
  const passo = estado.passo ? passos.get(estado.passo) : undefined;
  if (fim === 'menu' || !passo || (passo.tipo !== 'orcamento' && passo.tipo !== 'meus_orcamentos')) return executarDesde(definicao.inicio);
  return executarDesde(passo.proximo);
}
