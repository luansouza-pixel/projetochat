import { conferirCodigo } from './codigo';

// Decisão de acesso — função pura. Quem chama (lib/whatsapp/receber.ts) executa os efeitos.

export const MAX_TENTATIVAS_CODIGO = 5;
const SILENCIO_NEGADO_MS = 24 * 3600 * 1000;

export type EstadoAcesso = {
  exigirCodigo: boolean;
  autorizado: null | {
    id: number;
    ativo: boolean;
    ativadoEm: Date | null;
    codigoHash: string | null;
    codigoExpiraEm: Date | null;
    tentativasCodigo: number;
  };
  /** Última vez que este telefone recebeu a mensagem de acesso negado */
  ultimoNegadoEm: Date | null;
};

export type DecisaoAcesso =
  | { acao: 'ignorar' }
  | { acao: 'negar' }
  | { acao: 'liberado' }
  | { acao: 'pedirCodigo' }
  | { acao: 'codigoExpirado' }
  | { acao: 'codigoBloqueado' }
  | { acao: 'codigoErrado'; restantes: number }
  | { acao: 'ativar' };

export function decidirAcesso(estado: EstadoAcesso, texto: string | undefined, agora: Date): DecisaoAcesso {
  const { autorizado } = estado;

  if (!autorizado || !autorizado.ativo) {
    const avisadoRecentemente = estado.ultimoNegadoEm && agora.getTime() - estado.ultimoNegadoEm.getTime() < SILENCIO_NEGADO_MS;
    return avisadoRecentemente ? { acao: 'ignorar' } : { acao: 'negar' };
  }

  if (!estado.exigirCodigo || autorizado.ativadoEm) return { acao: 'liberado' };

  if (autorizado.tentativasCodigo >= MAX_TENTATIVAS_CODIGO) return { acao: 'codigoBloqueado' };

  if (!autorizado.codigoHash || !autorizado.codigoExpiraEm || autorizado.codigoExpiraEm <= agora) {
    return { acao: 'codigoExpirado' };
  }

  const digitado = (texto ?? '').replace(/\s/g, '');
  if (/^\d{6}$/.test(digitado)) {
    if (conferirCodigo(digitado, autorizado.id, autorizado.codigoHash)) return { acao: 'ativar' };
    const restantes = MAX_TENTATIVAS_CODIGO - (autorizado.tentativasCodigo + 1);
    return restantes <= 0 ? { acao: 'codigoBloqueado' } : { acao: 'codigoErrado', restantes };
  }

  return { acao: 'pedirCodigo' };
}
