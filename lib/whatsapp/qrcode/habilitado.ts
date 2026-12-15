// Canal "WhatsApp comum (QR Code)": só para testes, ligado por WHATSAPP_QRCODE=1 no .env.
// Usa biblioteca não oficial (Baileys); em produção o canal é a 360dialog.

export const MSG_QRCODE_DESLIGADO = 'O canal por QR Code está desligado. Ligue com WHATSAPP_QRCODE=1 no .env (só para testes).';

export function qrcodeHabilitado(): boolean {
  return process.env.WHATSAPP_QRCODE === '1';
}
