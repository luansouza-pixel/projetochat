// Descobre o tipo de um arquivo pelos primeiros bytes (assinatura), não pela extensão.
// O que não for reconhecido é recusado: HTML, SVG e executáveis nunca entram, mesmo renomeados.

export type CategoriaArquivo = 'imagem' | 'video' | 'audio' | 'documento';

type Tipo = { mime: string; categoria: CategoriaArquivo };

const comeca = (dados: Buffer, assinatura: number[] | string, inicio = 0) => {
  const bytes = typeof assinatura === 'string' ? Buffer.from(assinatura, 'latin1') : Buffer.from(assinatura);
  return dados.length >= inicio + bytes.length && dados.subarray(inicio, inicio + bytes.length).equals(bytes);
};

const extensao = (nome: string) => {
  const i = nome.lastIndexOf('.');
  return i >= 0 ? nome.slice(i + 1).toLowerCase() : '';
};

/** Formatos que são um ZIP por dentro (Office moderno, OpenDocument) */
const DENTRO_DO_ZIP: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  zip: 'application/zip',
};

/** Office antigo (formato OLE) */
const OLE: Record<string, string> = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
};

const TEXTO: Record<string, string> = { txt: 'text/plain', csv: 'text/csv' };

/** Marcas (major brand) de vídeo MP4 */
const MARCAS_MP4 = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash', 'MSNV', 'f4v ']);

/** Maior imagem que o WhatsApp aceita como imagem; acima disso vai como documento */
export const LIMITE_IMAGEM_WHATSAPP = 5 * 1024 * 1024;

function textoSimples(dados: Buffer): boolean {
  if (dados.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(dados);
  } catch {
    return false;
  }
  // Marcação que um navegador poderia interpretar como página
  const inicio = dados.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  return !inicio.startsWith('<');
}

export function detectarTipo(dados: Buffer, nome: string): Tipo | null {
  if (!dados.length) return null;
  const ext = extensao(nome);

  if (comeca(dados, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', categoria: 'imagem' };
  if (comeca(dados, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', categoria: 'imagem' };
  if (comeca(dados, 'RIFF') && comeca(dados, 'WEBP', 8)) return { mime: 'image/webp', categoria: 'imagem' };
  if (comeca(dados, 'GIF87a') || comeca(dados, 'GIF89a')) return { mime: 'image/gif', categoria: 'imagem' };

  if (comeca(dados, 'ftyp', 4)) {
    // A mesma caixa 'ftyp' abre MP4, M4A, HEIC/AVIF (fotos do iPhone) e QuickTime: só as marcas de MP4 servem
    const marca = dados.subarray(8, 12).toString('latin1');
    if (marca === 'M4A ' || marca === 'M4B ') return { mime: 'audio/mp4', categoria: 'audio' };
    if (MARCAS_MP4.has(marca)) return { mime: 'video/mp4', categoria: 'video' };
    return null;
  }
  if (comeca(dados, 'OggS')) return { mime: 'audio/ogg', categoria: 'audio' };
  if (comeca(dados, [0x1a, 0x45, 0xdf, 0xa3])) return { mime: 'audio/webm', categoria: 'audio' };
  if (comeca(dados, 'ID3') || (dados.length > 1 && dados[0] === 0xff && (dados[1] & 0xe0) === 0xe0)) {
    return { mime: 'audio/mpeg', categoria: 'audio' };
  }

  if (comeca(dados, '%PDF-')) return { mime: 'application/pdf', categoria: 'documento' };
  if (comeca(dados, [0x50, 0x4b, 0x03, 0x04])) {
    return DENTRO_DO_ZIP[ext] ? { mime: DENTRO_DO_ZIP[ext], categoria: 'documento' } : null;
  }
  if (comeca(dados, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return OLE[ext] ? { mime: OLE[ext], categoria: 'documento' } : null;
  }

  if (TEXTO[ext] && textoSimples(dados)) return { mime: TEXTO[ext], categoria: 'documento' };
  return null;
}

/** Como o arquivo vai pelo WhatsApp: cada tipo aceita poucos formatos (e imagem até 5 MB); o resto segue como documento. */
export function tipoWhatsApp(mime: string, tamanho = 0): CategoriaArquivo {
  if (mime === 'image/jpeg' || mime === 'image/png') return tamanho > LIMITE_IMAGEM_WHATSAPP ? 'documento' : 'imagem';
  if (mime === 'video/mp4') return 'video';
  if (['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac'].includes(mime)) return 'audio';
  return 'documento';
}

/** Categoria de exibição a partir do mime já validado (imagem, vídeo, áudio ou documento) */
export function detectarCategoriaPorMime(mime: string): CategoriaArquivo {
  if (mime.startsWith('image/')) return 'imagem';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'documento';
}
