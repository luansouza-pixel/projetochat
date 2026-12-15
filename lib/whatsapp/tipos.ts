// Tipos do canal WhatsApp, independentes do provedor (360dialog, Meta Cloud, QR Code...).

export type Localizacao = { latitude: number; longitude: number; nome?: string; endereco?: string };

export type TipoMidia = 'imagem' | 'video' | 'audio' | 'documento' | 'figurinha';

/** Mídia recebida: o suficiente para o provedor baixar o arquivo depois da verificação de acesso */
export type MidiaEntrada = {
  tipo: TipoMidia;
  mime?: string;
  nome?: string;
  /** id da mídia na 360dialog */
  id?: string;
  /** WAMessage original (Baileys), usada para baixar */
  bruta?: unknown;
};

export type MensagemEntrada = {
  /** ID da mensagem no WhatsApp (wamid) — usado para idempotência */
  wamid: string;
  /** Telefone de quem enviou, como o WhatsApp entrega (só dígitos, com DDI) */
  de: string;
  nomePerfil?: string;
  /**
   * escolha = resposta de botão/lista; midia = imagem, áudio, vídeo, documento, figurinha
   * (texto = legenda ou marcador como "[imagem]"); localizacao = pin (sem texto, o fluxo não a interpreta).
   */
  tipo: 'texto' | 'escolha' | 'midia' | 'localizacao' | 'outro';
  texto?: string;
  idEscolha?: string;
  midia?: MidiaEntrada;
  localizacao?: Localizacao;
  recebidaEm: Date;
};

export type StatusEntrega = {
  wamid: string;
  status: 'ENVIADA' | 'ENTREGUE' | 'LIDA' | 'ERRO';
  erro?: string;
};

/** O que o painel manda ao provedor. Mídia leva o id do Arquivo; a fila carrega os bytes na hora do envio. */
export type ConteudoSaida =
  | {
      tipo: 'texto';
      texto: string;
      /** Texto do controle de acesso (pedido de código, código errado...): pode ir a número cadastrado que ainda não ativou */
      acesso?: boolean;
    }
  | { tipo: 'midia'; midia: 'imagem' | 'video' | 'audio' | 'documento'; arquivoId: number; legenda?: string }
  | { tipo: 'localizacao'; localizacao: Localizacao };

export const MARCADORES_MIDIA: Record<TipoMidia, string> = {
  imagem: '[imagem]',
  audio: '[áudio]',
  video: '[vídeo]',
  documento: '[documento]',
  figurinha: '[figurinha]',
};

const textoLocalizacao = (l: Localizacao) => (l.nome ? `[localização] ${l.nome}` : '[localização]');

/** Texto que representa a mensagem enviada (coluna texto, prévia da conversa) */
export function textoDaSaida(c: ConteudoSaida): string {
  if (c.tipo === 'texto') return c.texto;
  if (c.tipo === 'midia') return c.legenda || MARCADORES_MIDIA[c.midia];
  return textoLocalizacao(c.localizacao);
}

/** Texto que representa a mensagem recebida (coluna texto, prévia da conversa) */
export function textoDaEntrada(m: MensagemEntrada): string {
  if (m.tipo === 'localizacao' && m.localizacao) return textoLocalizacao(m.localizacao);
  return m.texto ?? '';
}
