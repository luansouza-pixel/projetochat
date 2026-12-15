// Gera os PNGs do PWA e o .ico (favicon e app desktop) a partir dos SVGs em public/icons.
// Uso: node scripts/gerar-icones.mjs
import sharp from 'sharp';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';

const base = readFileSync('public/icons/icone.svg');
const maskable = readFileSync('public/icons/icone-maskable.svg');
const png = (svg, tamanho) => sharp(svg, { density: 384 }).resize(tamanho, tamanho).png().toBuffer();

const saidas = [
  ['public/icons/icone-192.png', base, 192],
  ['public/icons/icone-512.png', base, 512],
  ['public/icons/icone-maskable-192.png', maskable, 192],
  ['public/icons/icone-maskable-512.png', maskable, 512],
  ['public/icons/apple-touch-icon.png', maskable, 180],
];
for (const [arquivo, svg, tamanho] of saidas) writeFileSync(arquivo, await png(svg, tamanho));

// .ico com PNGs embutidos (formato aceito pelo Windows Vista+ e navegadores)
async function gerarIco(tamanhos) {
  const imagens = await Promise.all(tamanhos.map((t) => png(base, t)));
  const cabecalho = Buffer.alloc(6);
  cabecalho.writeUInt16LE(0, 0);
  cabecalho.writeUInt16LE(1, 2);
  cabecalho.writeUInt16LE(imagens.length, 4);
  let deslocamento = 6 + 16 * imagens.length;
  const entradas = imagens.map((img, i) => {
    const e = Buffer.alloc(16);
    const t = tamanhos[i];
    e.writeUInt8(t >= 256 ? 0 : t, 0);
    e.writeUInt8(t >= 256 ? 0 : t, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(img.length, 8);
    e.writeUInt32LE(deslocamento, 12);
    deslocamento += img.length;
    return e;
  });
  return Buffer.concat([cabecalho, ...entradas, ...imagens]);
}

writeFileSync('public/favicon.ico', await gerarIco([16, 32, 48]));
mkdirSync('desktop/build', { recursive: true });
writeFileSync('desktop/build/icon.ico', await gerarIco([16, 24, 32, 48, 64, 128, 256]));
writeFileSync('desktop/build/icon.png', await png(base, 512));
console.log('Ícones gerados.');
