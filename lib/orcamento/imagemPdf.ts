import { inflateSync } from 'zlib';

// O pdfkit decodifica PNG fora do nosso try/catch: um arquivo corrompido derrubaria o processo do painel.
// Por isso a imagem é conferida inteira antes de ir para o PDF (e ao salvar a logo).

const LADO_MAXIMO = 6000;
const PIXELS_MAXIMOS = 16_000_000;
const CANAIS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const tamanhoAceito = (largura: number, altura: number) => largura > 0 && altura > 0 && largura <= LADO_MAXIMO && altura <= LADO_MAXIMO && largura * altura <= PIXELS_MAXIMOS;

function pngSeguro(d: Buffer): boolean {
  if (d.toString('latin1', 12, 16) !== 'IHDR') return false;
  const [largura, altura, bits, cor, entrelacado] = [d.readUInt32BE(16), d.readUInt32BE(20), d[24], d[25], d[28]];
  const canais = CANAIS[cor];
  if (!tamanhoAceito(largura, altura) || !canais || ![1, 2, 4, 8, 16].includes(bits) || entrelacado !== 0) return false;

  const partes: Buffer[] = [];
  let paleta = false;
  let fim = false;
  for (let pos = 8; pos + 8 <= d.length && !fim; ) {
    const tamanho = d.readUInt32BE(pos);
    const tipo = d.toString('latin1', pos + 4, pos + 8);
    if (pos + 12 + tamanho > d.length) return false;
    if (tipo === 'IDAT') partes.push(d.subarray(pos + 8, pos + 8 + tamanho));
    if (tipo === 'PLTE') paleta = true;
    fim = tipo === 'IEND';
    pos += 12 + tamanho;
  }
  if (!fim || (cor === 3 && !paleta)) return false;

  const linha = Math.ceil((largura * canais * bits) / 8) + 1;
  const pixels = inflateSync(Buffer.concat(partes), { maxOutputLength: linha * altura + 1024 });
  if (pixels.length < linha * altura) return false;
  // O primeiro byte de cada linha é o filtro (0 a 4)
  for (let y = 0; y < altura; y++) if (pixels[y * linha] > 4) return false;
  return true;
}

function jpegSeguro(d: Buffer): boolean {
  for (let pos = 2; pos + 9 < d.length; ) {
    if (d[pos] !== 0xff) return false;
    const marca = d[pos + 1];
    // Início do quadro (SOF): traz o tamanho. C4, C8 e CC são outras tabelas.
    if (marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca)) {
      return tamanhoAceito(d.readUInt16BE(pos + 7), d.readUInt16BE(pos + 5)) && [1, 3, 4].includes(d[pos + 9]);
    }
    pos += 2 + d.readUInt16BE(pos + 2);
  }
  return false;
}

/** JPG ou PNG que o PDF consegue desenhar */
export function imagemSegura(dados: Buffer): boolean {
  try {
    if (dados[0] === 0xff && dados[1] === 0xd8) return jpegSeguro(dados);
    return dados.length > 33 && dados.toString('latin1', 1, 4) === 'PNG' && pngSeguro(dados);
  } catch {
    return false;
  }
}
