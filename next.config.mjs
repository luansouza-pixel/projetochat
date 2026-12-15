/** @type {import('next').NextConfig} */
const nextConfig = {
  // Biblioteca do WhatsApp comum (QR Code, só testes): carregada pelo Node, sem empacotar.
  // Empacotada, o instrumentation.ts quebra nas dependências opcionais dela (jimp, sharp...).
  serverExternalPackages: ['baileys'],
};

export default nextConfig;
