// Tipos do canal WhatsApp, independentes do provedor (360dialog, Meta Cloud...).

export type MensagemEntrada = {
  /** ID da mensagem no WhatsApp (wamid) — usado para idempotência */
  wamid: string;
  /** Telefone de quem enviou, como o WhatsApp entrega (só dígitos, com DDI) */
  de: string;
  nomePerfil?: string;
  /** escolha = resposta de botão/lista; midia = imagem, áudio, vídeo, documento, figurinha */
  tipo: 'texto' | 'escolha' | 'midia' | 'outro';
  texto?: string;
  idEscolha?: string;
  recebidaEm: Date;
};

export type StatusEntrega = {
  wamid: string;
  status: 'ENVIADA' | 'ENTREGUE' | 'LIDA' | 'ERRO';
  erro?: string;
};

/** O que o painel manda ao provedor. Listas e botões entram no plano 2. */
export type ConteudoSaida = {
  tipo: 'texto';
  texto: string;
  /** Texto do controle de acesso (pedido de código, código errado...): pode ir a número cadastrado que ainda não ativou */
  acesso?: boolean;
};
