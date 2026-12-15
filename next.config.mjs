/** @type {import('next').NextConfig} */
const nextConfig = {
  // Biblioteca do WhatsApp comum (QR Code, só testes): carregada pelo Node, sem empacotar.
  // Empacotada, o instrumentation.ts quebra nas dependências opcionais dela (jimp, sharp...).
  // ffmpeg-static aponta para o binário dentro de node_modules: empacotado, o caminho quebraria.
  serverExternalPackages: ['baileys', 'ffmpeg-static'],
};

export default nextConfig;
