import { describe, expect, test } from 'vitest';
import { detectarCategoriaPorMime, detectarTipo, tipoWhatsApp } from '../lib/arquivos/tipo';

const b = (...partes: (number[] | string)[]) =>
  Buffer.concat(partes.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));

describe('detectarTipo', () => {
  test('imagens', () => {
    expect(detectarTipo(b([0xff, 0xd8, 0xff, 0xe0], 'resto'), 'foto.jpg')).toEqual({ mime: 'image/jpeg', categoria: 'imagem' });
    expect(detectarTipo(b([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'x'), 'a.png')).toEqual({ mime: 'image/png', categoria: 'imagem' });
    expect(detectarTipo(b('RIFF', [1, 2, 3, 4], 'WEBPVP8 '), 'a.webp')).toEqual({ mime: 'image/webp', categoria: 'imagem' });
    expect(detectarTipo(b('GIF89a', [0, 0]), 'a.gif')).toEqual({ mime: 'image/gif', categoria: 'imagem' });
  });

  test('vídeo e áudio', () => {
    expect(detectarTipo(b([0, 0, 0, 0x18], 'ftypisom', [0, 0]), 'v.mp4')).toEqual({ mime: 'video/mp4', categoria: 'video' });
    expect(detectarTipo(b([0, 0, 0, 0x18], 'ftypM4A ', [0, 0]), 'a.m4a')).toEqual({ mime: 'audio/mp4', categoria: 'audio' });
    expect(detectarTipo(b('OggS', [0, 2]), 'v.ogg')).toEqual({ mime: 'audio/ogg', categoria: 'audio' });
    expect(detectarTipo(b([0x1a, 0x45, 0xdf, 0xa3], 'x'), 'v.webm')).toEqual({ mime: 'audio/webm', categoria: 'audio' });
    expect(detectarTipo(b('ID3', [3, 0]), 'm.mp3')).toEqual({ mime: 'audio/mpeg', categoria: 'audio' });
  });

  test('documentos', () => {
    expect(detectarTipo(b('%PDF-1.7\n'), 'orc.pdf')).toEqual({ mime: 'application/pdf', categoria: 'documento' });
    const zip = b('PK', [3, 4], 'resto');
    expect(detectarTipo(zip, 'orc.xlsx')?.mime).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(detectarTipo(zip, 'orc.docx')?.mime).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(detectarTipo(zip, 'pacote.zip')).toEqual({ mime: 'application/zip', categoria: 'documento' });
    expect(detectarTipo(zip, 'x.exe')).toBeNull();
    const ole = b([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(detectarTipo(ole, 'a.xls')?.mime).toBe('application/vnd.ms-excel');
    expect(detectarTipo(ole, 'a.doc')?.mime).toBe('application/msword');
  });

  test('texto simples só com extensão txt/csv, sem byte nulo', () => {
    expect(detectarTipo(Buffer.from('codigo;nome\n1;Cabo ç\n'), 'lista.csv')).toEqual({ mime: 'text/csv', categoria: 'documento' });
    expect(detectarTipo(Buffer.from('anotação'), 'nota.txt')).toEqual({ mime: 'text/plain', categoria: 'documento' });
    expect(detectarTipo(b('abc', [0], 'def'), 'nota.txt')).toBeNull();
    expect(detectarTipo(Buffer.from('texto'), 'nota.md')).toBeNull();
  });

  test('recusa html, svg, executável e vazio, mesmo com extensão trocada', () => {
    expect(detectarTipo(Buffer.from('<!DOCTYPE html><html>'), 'x.pdf')).toBeNull();
    expect(detectarTipo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">'), 'a.png')).toBeNull();
    expect(detectarTipo(Buffer.from('<html><script>'), 'a.txt')).toBeNull();
    expect(detectarTipo(b('MZ', [0x90, 0]), 'a.exe')).toBeNull();
    expect(detectarTipo(Buffer.alloc(0), 'a.png')).toBeNull();
  });
});

describe('tipoWhatsApp', () => {
  test('o que o WhatsApp aceita em cada tipo; o resto vai como documento', () => {
    expect(tipoWhatsApp('image/jpeg')).toBe('imagem');
    expect(tipoWhatsApp('image/png')).toBe('imagem');
    expect(tipoWhatsApp('image/webp')).toBe('documento');
    expect(tipoWhatsApp('video/mp4')).toBe('video');
    expect(tipoWhatsApp('audio/ogg')).toBe('audio');
    expect(tipoWhatsApp('audio/mpeg')).toBe('audio');
    expect(tipoWhatsApp('application/pdf')).toBe('documento');
  });
});

test('detectarCategoriaPorMime (exibição no chat interno)', () => {
  expect(detectarCategoriaPorMime('image/webp')).toBe('imagem');
  expect(detectarCategoriaPorMime('video/mp4')).toBe('video');
  expect(detectarCategoriaPorMime('audio/ogg')).toBe('audio');
  expect(detectarCategoriaPorMime('application/pdf')).toBe('documento');
});

describe('correções da revisão final', () => {
  test('ftyp de foto (HEIC/AVIF) e QuickTime não viram vídeo mp4', () => {
    const ftyp = (marca: string) => b([0, 0, 0, 0x18], 'ftyp' + marca, [0, 0]);
    expect(detectarTipo(ftyp('heic'), 'foto.heic')).toBeNull();
    expect(detectarTipo(ftyp('mif1'), 'foto.heic')).toBeNull();
    expect(detectarTipo(ftyp('avif'), 'foto.avif')).toBeNull();
    expect(detectarTipo(ftyp('qt  '), 'v.mov')).toBeNull();
    for (const marca of ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash']) {
      expect(detectarTipo(ftyp(marca), 'v.mp4')?.mime).toBe('video/mp4');
    }
  });

  test('imagem acima de 5 MB vai como documento (limite de imagem do WhatsApp)', () => {
    expect(tipoWhatsApp('image/jpeg', 5 * 1024 * 1024)).toBe('imagem');
    expect(tipoWhatsApp('image/jpeg', 5 * 1024 * 1024 + 1)).toBe('documento');
    expect(tipoWhatsApp('image/png', 7 * 1024 * 1024)).toBe('documento');
    expect(tipoWhatsApp('video/mp4', 15 * 1024 * 1024)).toBe('video');
  });
});
