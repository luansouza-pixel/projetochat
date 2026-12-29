import type { Localizacao } from '../../lib/whatsapp/tipos';

import type { ArquivoResumo } from '../../lib/arquivosCliente';

export type { ArquivoResumo };

export type StatusConversa = 'BOT' | 'FILA' | 'ATIVO' | 'FINALIZADO';

export type ConversaLista = {
  id: number;
  protocolo: string;
  status: StatusConversa;
  naoLidas: number;
  ultimaMensagem: string | null;
  ultimaMensagemEm: string;
  abertaEm: string;
  contato: { id: number; nome: string; telefone: string; tags: string[]; empresaContato: string | null };
  operador: { id: number; nome: string } | null;
  departamento: { id: number; nome: string } | null;
  filial: { id: number; nome: string } | null;
  canal: { id: number; nome: string; numero: string } | null;
  /** Orçamento em montagem, gravando ou com erro */
  aguardandoOrcamento: boolean;
};

export type ConversaDetalhe = ConversaLista & {
  resumo: string | null;
  /** Em atendimento e o canal tem fluxo do bot publicado */
  podeRetomarBot: boolean;
  contato: ConversaLista['contato'] & { email: string | null; documento: string | null; notas: string | null };
};

export type MensagemChat = {
  id: number;
  direcao: 'ENTRADA' | 'SAIDA';
  origem: 'CONTATO' | 'OPERADOR' | 'BOT' | 'IA' | 'SISTEMA';
  tipo: string;
  texto: string | null;
  midiaUrl: string | null;
  interna: boolean;
  status: 'PENDENTE' | 'ENVIANDO' | 'ENVIADA' | 'ENTREGUE' | 'LIDA' | 'ERRO' | 'RECEBIDA';
  erro: string | null;
  criadoEm: string;
  autor: { id: number; nome: string } | null;
  arquivo: ArquivoResumo | null;
  localizacao: Localizacao | null;
};

export type UsuarioResumo = { id: number; nome: string; ativo: boolean };
