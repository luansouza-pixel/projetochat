/** @type {import('next').NextConfig} */
const nextConfig = {
  // Biblioteca do WhatsApp comum (QR Code, só testes): carregada pelo Node, sem empacotar.
  // Empacotada, o instrumentation.ts quebra nas dependências opcionais dela (jimp, sharp...).
  // ffmpeg-static aponta para o binário dentro de node_modules: empacotado, o caminho quebraria.
  // pdfkit lê as fontes (.afm) da própria pasta em tempo de execução: empacotado, não as acharia.
  serverExternalPackages: ['baileys', 'ffmpeg-static', 'pdfkit'],
};

export default nextConfig;
