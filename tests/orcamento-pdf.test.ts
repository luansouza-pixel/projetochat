import { describe, expect, it } from 'vitest';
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

const base = {
  empresa: { nome: 'MULTISEG TESTE LTDA', cnpj: '11.222.333/0001-81' },
  filial: { nome: 'Matriz', endereco: 'Rua A, 100 - Centro', telefone: '(66) 3333-4444' },
  nunota: 12345,
  teste: false,
  data: new Date('2026-12-16T13:00:00Z'),
  validoAte: new Date('2026-12-23T13:00:00Z'),
  instalador: 'João Instalador',
  clienteNome: 'Maria Cliente',
  clienteTelefone: '(66) 99999-0000',
  itens: [
    { codProd: 10234, descricao: 'CABO FLEXÍVEL 2,5MM', unidade: 'RL', quantidade: 10, precoUnitario: 100.45, total: 1004.5 },
    { codProd: 555, descricao: 'FITA ISOLANTE', unidade: 'UN', quantidade: 2.5, precoUnitario: 92, total: 230 },
  ],
  totalNota: 1234.5,
};

describe('gerarPdfOrcamento', () => {
  it('gera um PDF com número, cliente, itens, total do Sankhya, validade e o aviso', async () => {
    const pdf = await gerarPdfOrcamento(base, { comprimir: false });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    const texto = textoDoPdf(pdf);
    expect(texto).toContain('Orçamento nº 12345');
    expect(texto).toContain('Maria Cliente');
    expect(texto).toContain('João Instalador');
    expect(texto).toContain('CABO FLEXÍVEL 2,5MM');
    expect(texto).toContain('R$ 1.234,50');
    expect(texto).toContain('23/12/2026');
    expect(texto).toContain('Preços e disponibilidade sujeitos a confirmação.');
    expect(texto).not.toContain('ORÇAMENTO DE TESTE');
  });

  it('orçamento de teste traz o aviso em destaque', async () => {
    const texto = textoDoPdf(await gerarPdfOrcamento({ ...base, teste: true }, { comprimir: false }));
    expect(texto).toContain('ORÇAMENTO DE TESTE — não vale como proposta');
  });

  it('60 itens quebram em mais de uma página', async () => {
    const itens = Array.from({ length: 60 }, (_, i) => ({ codProd: 1000 + i, descricao: `PRODUTO ${i + 1}`, unidade: 'UN', quantidade: 1, precoUnitario: 10, total: 10 }));
    const pdf = await gerarPdfOrcamento({ ...base, itens, totalNota: 600 }, { comprimir: false });
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(textoDoPdf(pdf)).toContain('PRODUTO 60');
  });

  it('comprimido por padrão (menor) e sem filial não quebra', async () => {
    const pdf = await gerarPdfOrcamento({ ...base, filial: null });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.length).toBeLessThan((await gerarPdfOrcamento(base, { comprimir: false })).length);
  });
});
