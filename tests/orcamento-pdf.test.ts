import { deflateSync } from 'zlib';
import { describe, expect, it } from 'vitest';
import { imagemSegura } from '../lib/orcamento/imagemPdf';
import { gerarPdfOrcamento } from '../lib/orcamento/pdf';

/**
 * Texto de um PDF do pdfkit sem compressão: cada trecho vem como <hex> dentro de TJ/Tj, na codificação
 * WinAnsi (windows-1252: acentos do português e o travessão). Trechos de um mesmo TJ são juntados.
 */
const winAnsi = new TextDecoder('windows-1252');

function textoDoPdf(pdf: Buffer): string {
  const bruto = pdf.toString('latin1');
  const linhas: string[] = [];
  for (const m of bruto.matchAll(/\[([^\]]*)\]\s*TJ|<([0-9a-fA-F]+)>\s*Tj/g)) {
    const pedacos = m[1] !== undefined ? [...m[1].matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => x[1]) : [m[2]];
    linhas.push(pedacos.map((h) => winAnsi.decode(Buffer.from(h, 'hex'))).join(''));
  }
  return linhas.join('\n');
}

/** PNG RGBA de verdade (a parte transparente é decodificada depois, fora do alcance de um try/catch) */
function png(lado: number, dados = deflateSync(Buffer.alloc((lado * 4 + 1) * lado))): Buffer {
  const bloco = (tipo: string, corpo: Buffer) => {
    const tamanho = Buffer.alloc(4);
    tamanho.writeUInt32BE(corpo.length);
    return Buffer.concat([tamanho, Buffer.from(tipo, 'latin1'), corpo, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bloco('IHDR', ihdr), bloco('IDAT', dados), bloco('IEND', Buffer.alloc(0))]);
}
const imagens = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Subtype \/Image\b/g) ?? []).length;

const base = {
  instalador: { nome: 'João Energia Solar', endereco: 'Rua das Placas, 50 - Sinop/MT', telefone: '+55 66 98888-7777', logo: null as Buffer | null },
  empresa: { nome: 'MULTISEG TESTE LTDA', cnpj: '11222333000181' },
  filial: { nome: 'Matriz', endereco: 'Rua A, 100 - Centro' },
  numero: 12345,
  teste: false,
  data: new Date('2026-12-16T13:00:00Z'),
  validoAte: new Date('2026-12-23T13:00:00Z'),
  clienteNome: 'Maria Cliente' as string | null,
  clienteTelefone: '(66) 99999-0000',
  itens: [
    { codProd: 10234, descricao: 'CABO FLEXÍVEL 2,5MM', unidade: 'RL', quantidade: 10, precoUnitario: 100.45, total: 1004.5, foto: null as Buffer | null },
    { codProd: 555, descricao: 'FITA ISOLANTE', unidade: 'UN', quantidade: 2.5, precoUnitario: 92, total: 230, foto: null as Buffer | null },
  ],
  total: 1234.5,
};

describe('gerarPdfOrcamento', () => {
  it('traz instalador com endereço, cliente, itens, preços, validade e o fornecedor', async () => {
    const pdf = await gerarPdfOrcamento(base, { comprimir: false });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    const texto = textoDoPdf(pdf);
    for (const trecho of [
      'João Energia Solar', 'Rua das Placas, 50 - Sinop/MT', '+55 66 98888-7777', 'Orçamento nº 12345', 'Maria Cliente', 'CABO FLEXÍVEL 2,5MM',
      'R$ 100,45', 'R$ 1.234,50', '23/12/2026', 'Preços e disponibilidade sujeitos a confirmação.', 'MULTISEG TESTE LTDA', 'CNPJ 11.222.333/0001-81',
    ]) expect(texto).toContain(trecho);
    expect(texto).not.toContain('ORÇAMENTO DE TESTE');
    expect(imagens(pdf)).toBe(0);
  });

  it('logo do instalador e fotos dos itens entram no PDF', async () => {
    const itens = [{ ...base.itens[0], foto: png(6) }, base.itens[1]];
    // cada PNG com transparência vira duas imagens no PDF: a cor e a máscara
    expect(imagens(await gerarPdfOrcamento({ ...base, instalador: { ...base.instalador, logo: png(8) }, itens }, { comprimir: false }))).toBe(4);
  });

  it('imagem com defeito é ignorada sem derrubar o painel', async () => {
    const pngEnorme = png(8);
    pngEnorme.writeUInt32BE(60000, 16);
    const ruins = [png(8, Buffer.from('lixo')), png(8, deflateSync(Buffer.alloc(3))), png(8, deflateSync(Buffer.alloc(33 * 8, 9))), pngEnorme, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), Buffer.from('GIF89a')];
    for (const logo of ruins) {
      expect(imagemSegura(logo)).toBe(false);
      expect(imagens(await gerarPdfOrcamento({ ...base, instalador: { ...base.instalador, logo } }, { comprimir: false }))).toBe(0);
    }
    expect(imagemSegura(png(8))).toBe(true);
  });

  it('orçamento de teste traz o aviso em destaque', async () => {
    const texto = textoDoPdf(await gerarPdfOrcamento({ ...base, teste: true }, { comprimir: false }));
    expect(texto).toContain('ORÇAMENTO DE TESTE — não vale como proposta');
  });

  it('60 itens com foto quebram em várias páginas', async () => {
    const foto = png(6);
    const itens = Array.from({ length: 60 }, (_, i) => ({ codProd: 1000 + i, descricao: `PRODUTO ${i + 1}`, unidade: 'UN', quantidade: 1, precoUnitario: 10, total: 10, foto }));
    const pdf = await gerarPdfOrcamento({ ...base, itens, total: 600 }, { comprimir: false });
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(textoDoPdf(pdf)).toContain('PRODUTO 60');
  });

  it('comprimido por padrão; sem filial, cliente nem endereço não quebra', async () => {
    const pdf = await gerarPdfOrcamento({ ...base, filial: null, clienteNome: null, instalador: { nome: 'João', endereco: null, telefone: null, logo: null } });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.length).toBeLessThan((await gerarPdfOrcamento(base, { comprimir: false })).length);
  });
});
