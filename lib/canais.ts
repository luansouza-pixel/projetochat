import { Prisma, ProvedorCanal } from '@prisma/client';
import { ErroHttp } from './api';
import { cifrar, decifrar } from './cripto';
import { MSG_QRCODE_DESLIGADO, qrcodeHabilitado } from './whatsapp/qrcode/habilitado';

// Campos lidos do banco para a tela de canais
export const camposCanal = {
  id: true,
  nome: true,
  numero: true,
  provedor: true,
  status: true,
  ativo: true,
  filialId: true,
  fluxoId: true,
  webhookToken: true,
  criadoEm: true,
  credenciais: true,
  filial: { select: { id: true, nome: true } },
} satisfies Prisma.CanalSelect;

type CanalBanco = Prisma.CanalGetPayload<{ select: typeof camposCanal }>;

/** Remove os segredos e informa só quais credenciais estão preenchidas */
export function canalPublico({ credenciais, ...canal }: CanalBanco) {
  const cred = (credenciais || {}) as Record<string, unknown>;
  return {
    ...canal,
    webhookPath: `/api/webhooks/whatsapp/${canal.webhookToken}`,
    credenciaisPreenchidas: Object.keys(cred).filter((k) => k !== 'segredoWebhook' && Boolean(cred[k])),
    /** O webhook já foi cadastrado na 360dialog com o cabeçalho secreto */
    webhookRegistrado: Boolean(cred.segredoWebhook),
  };
}

export function lerProvedor(valor: unknown): ProvedorCanal | undefined {
  if (valor === undefined) return undefined;
  if (typeof valor !== 'string' || !(valor in ProvedorCanal)) throw new ErroHttp(400, 'Provedor inválido.');
  if (valor === 'WHATSAPP_QRCODE' && !qrcodeHabilitado()) throw new ErroHttp(400, MSG_QRCODE_DESLIGADO);
  return valor as ProvedorCanal;
}

const CHAVES_CREDENCIAIS = ['apiKey', 'phoneNumberId', 'wabaId', 'accessToken', 'appSecret', 'verifyToken'];

/** Só aceita chaves conhecidas; valores vazios mantêm o que já estava salvo. Os valores novos são gravados cifrados. */
export function mesclarCredenciais(atual: unknown, novas: unknown): Record<string, string> {
  const base = { ...((atual as Record<string, string>) || {}) };
  if (novas && typeof novas === 'object') {
    for (const chave of CHAVES_CREDENCIAIS) {
      const valor = (novas as Record<string, unknown>)[chave];
      if (typeof valor === 'string' && valor.trim()) base[chave] = cifrar(valor.trim());
    }
  }
  return base;
}

/** Credenciais do canal já decifradas — só para uso no servidor (envio ao provedor). */
export function credenciaisDoCanal(credenciais: unknown): Record<string, string> {
  const resultado: Record<string, string> = {};
  if (!credenciais || typeof credenciais !== 'object') return resultado;
  for (const [chave, valor] of Object.entries(credenciais as Record<string, unknown>)) {
    if (typeof valor === 'string' && valor) resultado[chave] = decifrar(valor);
  }
  return resultado;
}
