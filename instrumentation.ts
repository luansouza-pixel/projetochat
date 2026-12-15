// Executado uma vez quando o servidor Next.js sobe (só no runtime Node):
// inicia a fila de saída do WhatsApp e, se ligado, reconecta os WhatsApps de teste (QR Code).
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { iniciarProcessadorFila } = await import('./lib/whatsapp/fila');
    iniciarProcessadorFila();

    const { qrcodeHabilitado } = await import('./lib/whatsapp/qrcode/habilitado');
    if (qrcodeHabilitado()) {
      const { reconectarSalvas } = await import('./lib/whatsapp/qrcode/sessao');
      reconectarSalvas().catch((erro) => console.error('[whatsapp-qrcode] falha ao reconectar', erro));
    }
  }
}
