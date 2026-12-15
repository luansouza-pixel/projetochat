import type { MensagemEntrada, StatusEntrega } from '../tipos';

// Converte eventos da biblioteca do WhatsApp comum (Baileys) nos tipos do painel.
// Funções puras: o gerenciador de sessões (sessao.ts) só repassa o resultado ao recebimento.

/** Forma mínima de uma mensagem da Baileys (WAMessage) usada aqui */
export type MensagemBaileys = {
  key: { id?: string | null; remoteJid?: string | null; remoteJidAlt?: string | null; fromMe?: boolean | null };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  message?: Record<string, any> | null;
  pushName?: string | null;
};

const SUFIXO_USUARIO = '@s.whatsapp.net';

/** "5511988887777:12@s.whatsapp.net" → "5511988887777". Grupo, LID, status e canais → null. */
export function telefoneDoJid(jid?: string | null): string | null {
  if (!jid || !jid.endsWith(SUFIXO_USUARIO)) return null;
  const telefone = jid.slice(0, -SUFIXO_USUARIO.length).split(':')[0];
  return /^\d{8,15}$/.test(telefone) ? telefone : null;
}

export function jidDoTelefone(telefone: string): string {
  return `${telefone}${SUFIXO_USUARIO}`;
}

const EMBRULHOS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'editedMessage'];
const MIDIAS = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage', 'ptvMessage'];
const IGNORADAS = ['reactionMessage', 'protocolMessage', 'senderKeyDistributionMessage', 'messageContextInfo', 'pollUpdateMessage', 'keepInChatMessage'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function desembrulhar(message: Record<string, any>): Record<string, any> {
  for (let i = 0; i < 5; i++) {
    const chave = EMBRULHOS.find((k) => message[k]?.message);
    if (!chave) break;
    message = message[chave].message;
  }
  return message;
}

export function lerMensagemBaileys(m: MensagemBaileys, agora: Date): MensagemEntrada | null {
  const { key } = m;
  if (!key.id || key.fromMe || !m.message) return null;
  const de = telefoneDoJid(key.remoteJid) ?? (key.remoteJid?.endsWith('@lid') ? telefoneDoJid(key.remoteJidAlt) : null);
  if (!de) return null;

  const message = desembrulhar(m.message);
  const chaves = Object.keys(message).filter((k) => message[k] != null);
  const base = { wamid: key.id, de, nomePerfil: m.pushName ?? undefined, recebidaEm: agora };

  if (typeof message.conversation === 'string') return { ...base, tipo: 'texto', texto: message.conversation };
  if (typeof message.extendedTextMessage?.text === 'string') return { ...base, tipo: 'texto', texto: message.extendedTextMessage.text };

  const midia = MIDIAS.find((k) => message[k]);
  if (midia) {
    const legenda = message[midia].caption;
    return { ...base, tipo: 'midia', ...(typeof legenda === 'string' && legenda ? { texto: legenda } : {}) };
  }

  const relevantes = chaves.filter((k) => !IGNORADAS.includes(k));
  if (!relevantes.length) return null;
  return { ...base, tipo: 'outro' };
}

/** Códigos de proto.WebMessageInfo.Status: 0 erro, 1 pendente, 2 servidor, 3 entregue, 4 lida, 5 reproduzida */
export function lerStatusBaileys(u: { key: { id?: string | null; fromMe?: boolean | null }; update: { status?: number | null } }): StatusEntrega | null {
  if (!u.key.id || !u.key.fromMe || u.update.status == null) return null;
  switch (u.update.status) {
    case 0:
      return { wamid: u.key.id, status: 'ERRO', erro: 'Falha no envio pelo WhatsApp' };
    case 2:
      return { wamid: u.key.id, status: 'ENVIADA' };
    case 3:
      return { wamid: u.key.id, status: 'ENTREGUE' };
    case 4:
    case 5:
      return { wamid: u.key.id, status: 'LIDA' };
    default:
      return null;
  }
}
