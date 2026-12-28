// Formato do fluxo do bot (Fluxo.definicao publicada e Fluxo.rascunho em edição).
// Passos de tipos prontos; cada passo aponta para o próximo pelo id. Ver docs/superpowers/specs/2026-12-12-qrcode-e-editor-de-fluxo-design.md §6.

type PassoBase = { id: string; nome: string };

export type PassoMensagem = PassoBase & { tipo: 'mensagem'; texto: string; proximo: string | null };

export type OpcaoMenu = { id: string; rotulo: string; proximo: string | null };
export type PassoMenu = PassoBase & { tipo: 'menu'; texto: string; opcoes: OpcaoMenu[] };

export type PassoPergunta = PassoBase & { tipo: 'pergunta'; texto: string; variavel: string; proximo: string | null };

/** padrao = departamento padrão da empresa (Configurações → Números autorizados) */
export type DestinoTransferencia = { tipo: 'departamento'; departamentoId: number } | { tipo: 'vendedor' } | { tipo: 'padrao' };
export type PassoTransferir = PassoBase & { tipo: 'transferir'; texto?: string; destino: DestinoTransferencia };

/** dias: 0 = domingo … 6 = sábado; inicio/fim 'HH:MM' no horário de Brasília */
export type PassoHorario = PassoBase & { tipo: 'horario'; dias: number[]; inicio: string; fim: string; dentro: string | null; fora: string | null };

export type PassoEncerrar = PassoBase & { tipo: 'encerrar'; texto: string };

/**
 * Consulta de produto no ERP (Configurações → Integração ERP): pergunta o código ou nome, responde com o preço
 * da tabela escolhida e a quantidade disponível, e segue para o próximo passo. Não encontrou: pede outro texto.
 * ERP fora do ar: avisa e passa para o departamento padrão.
 */
export type PassoConsultaProduto = PassoBase & {
  tipo: 'consulta_produto';
  texto: string;
  tabela: string;
  proximo: string | null;
  /** Passo de orçamento da opção "Adicionar ao orçamento" no detalhe do produto; sem ele, a opção não aparece */
  orcamento?: string | null;
};

/**
 * Orçamento pelo WhatsApp (lib/orcamento/conversa.ts): carrinho → cliente → resumo → grava no Sankhya e envia o PDF.
 * tabela = preço de referência mostrado nos produtos buscados (o orçamento usa a tabela do parceiro no Sankhya).
 */
export type PassoOrcamento = PassoBase & { tipo: 'orcamento'; tabela: string; proximo: string | null };

/** Últimos 5 orçamentos enviados do número, com "Reenviar PDF" e "Quero fechar pedido" */
export type PassoMeusOrcamentos = PassoBase & { tipo: 'meus_orcamentos'; proximo: string | null };

/**
 * Assistente de IA: o cliente escreve livremente e a IA diz só o que ele quer (Intencao); o resto é a consulta de produto.
 * Vale para números com o assistente ligado; os outros seguem por `desligado` sem ver este passo.
 */
export type PassoAssistente = PassoBase & {
  tipo: 'assistente';
  texto: string;
  tabela: string;
  proximo: string | null;
  desligado: string | null;
  orcamento?: string | null;
};

export type Passo =
  | PassoMensagem
  | PassoMenu
  | PassoPergunta
  | PassoTransferir
  | PassoHorario
  | PassoEncerrar
  | PassoConsultaProduto
  | PassoAssistente
  | PassoOrcamento
  | PassoMeusOrcamentos;
export type TipoPasso = Passo['tipo'];

export type Definicao = { inicio: string; passos: Passo[] };

/** Estado do fluxo numa conversa (Conversa.fluxoEstado) */
export type EstadoFluxo = {
  fluxoId: number;
  versao: number;
  /** Passo que espera a resposta (menu ou pergunta); null = terminou */
  passo: string | null;
  variaveis: Record<string, string>;
  /** Respostas inválidas seguidas no passo atual */
  erros: number;
  atualizadoEm: string;
  /** Passo de consulta: produtos da última busca (lista) e o escolhido (detalhe com as opções) */
  consulta?: { produtos: ProdutoConsulta[]; escolhido?: string };
  /** Passo do assistente: últimas mensagens do cliente (contexto da IA) */
  assistente?: { falas: string[] };
  /** Passos de orçamento: onde a conversa está (formato de lib/orcamento/conversa.ts) */
  orcamento?: unknown;
};

/** Produto achado numa consulta do bot; detalhe = texto pronto (preço de referência e estoque) */
export type ProdutoConsulta = { codigo: string; nome: string; unidade: string | null; detalhe: string };

/** O que o cliente quis dizer numa mensagem livre (lib/assistente/interpretar.ts). A IA só classifica: nunca escreve a resposta. */
export type Intencao = { tipo: 'buscar'; busca: string } | { tipo: 'saudacao' | 'orcamento' | 'atendente' | 'nao_entendi' };

export const TIPOS_PASSO: TipoPasso[] = ['mensagem', 'menu', 'pergunta', 'consulta_produto', 'assistente', 'orcamento', 'meus_orcamentos', 'transferir', 'horario', 'encerrar'];
/** produto = último texto procurado num passo de consulta */
export const VARIAVEIS_RESERVADAS = ['nome', 'vendedor', 'produto'];
