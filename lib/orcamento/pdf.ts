import { existsSync } from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { formatarMoeda, formatarQuantidade } from '../erp/mapear';
import { dataSankhya } from '../erp/orcamentoSankhya';

// PDF do orçamento enviado ao instalador pelo WhatsApp. Só valores devolvidos pelo Sankhya (nunca um preço do painel).

export type DadosPdfOrcamento = {
  empresa: { nome: string; cnpj: string };
  filial: { nome: string; endereco?: string | null; telefone?: string | null } | null;
  nunota: number;
  teste: boolean;
  data: Date;
  validoAte: Date;
  instalador: string;
  clienteNome: string;
  clienteTelefone?: string | null;
  itens: { codProd: number; descricao: string; unidade: string | null; quantidade: number; precoUnitario: number; total: number }[];
  totalNota: number;
};

export const nomeArquivoPdf = (nunota: number) => `orcamento-${nunota}.pdf`;

const LOGO = path.join(process.cwd(), 'public', 'icons', 'icone-192.png');
const MARGEM = 40;
const COLUNAS = [
  { titulo: 'Código', largura: 55, alinhar: 'left' as const },
  { titulo: 'Descrição', largura: 215, alinhar: 'left' as const },
  { titulo: 'Un.', largura: 35, alinhar: 'left' as const },
  { titulo: 'Qtd.', largura: 50, alinhar: 'right' as const },
  { titulo: 'Unitário', largura: 75, alinhar: 'right' as const },
  { titulo: 'Total', largura: 85, alinhar: 'right' as const },
];
const CINZA = '#555555';

export function gerarPdfOrcamento(d: DadosPdfOrcamento, opcoes: { comprimir?: boolean } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGEM, compress: opcoes.comprimir ?? true, info: { Title: `Orçamento nº ${d.nunota}`, Author: d.empresa.nome } });
    const partes: Buffer[] = [];
    doc.on('data', (p: Buffer) => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    const largura = doc.page.width - MARGEM * 2;
    const limite = () => doc.page.height - MARGEM - 30;

    // Cabeçalho: logo, empresa e filial
    let x = MARGEM;
    if (existsSync(LOGO)) {
      doc.image(LOGO, MARGEM, MARGEM, { width: 48 });
      x = MARGEM + 60;
    }
    doc.font('Helvetica-Bold').fontSize(13).fillColor('black').text(d.empresa.nome, x, MARGEM, { width: largura - (x - MARGEM) });
    doc.font('Helvetica').fontSize(9).fillColor(CINZA).text(`CNPJ: ${d.empresa.cnpj}`, x);
    if (d.filial) {
      doc.text([d.filial.nome, d.filial.endereco, d.filial.telefone].filter(Boolean).join(' · '), x);
    }
    doc.moveDown(1.5);
    doc.x = MARGEM;

    doc.font('Helvetica-Bold').fontSize(18).fillColor('black').text(`Orçamento nº ${d.nunota}`);
    if (d.teste) {
      const y = doc.y + 4;
      doc.rect(MARGEM, y, largura, 22).fill('#FDECEA');
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#B3261E').text('ORÇAMENTO DE TESTE — não vale como proposta', MARGEM, y + 6, { width: largura, align: 'center' });
      doc.y = y + 28;
    }
    doc.moveDown(0.5);
    doc.font('Helvetica').fontSize(10).fillColor('black');
    doc.text(`Data: ${dataSankhya(d.data)}     Válido até: ${dataSankhya(d.validoAte)}`);
    doc.text(`Instalador: ${d.instalador}`);
    doc.text(`Cliente: ${d.clienteNome}${d.clienteTelefone ? `     Telefone: ${d.clienteTelefone}` : ''}`);
    doc.moveDown(1);

    // Tabela de itens, repetindo o cabeçalho a cada página
    const linha = (valores: string[], negrito: boolean) => {
      doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('black');
      const altura = Math.max(...valores.map((v, i) => doc.heightOfString(v, { width: COLUNAS[i].largura - 6 }))) + 6;
      if (doc.y + altura > limite()) {
        doc.addPage();
        if (!negrito) cabecalhoTabela();
        doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('black');
      }
      const y = doc.y;
      let cx = MARGEM;
      valores.forEach((v, i) => {
        doc.text(v, cx + 3, y + 3, { width: COLUNAS[i].largura - 6, align: COLUNAS[i].alinhar });
        cx += COLUNAS[i].largura;
      });
      doc.moveTo(MARGEM, y + altura).lineTo(MARGEM + largura, y + altura).strokeColor('#DDDDDD').lineWidth(0.5).stroke();
      doc.y = y + altura;
      doc.x = MARGEM;
    };
    const cabecalhoTabela = () => linha(COLUNAS.map((c) => c.titulo), true);

    cabecalhoTabela();
    for (const item of d.itens) {
      linha(
        [String(item.codProd), item.descricao, item.unidade ?? '', formatarQuantidade(item.quantidade), formatarMoeda(item.precoUnitario), formatarMoeda(item.total)],
        false,
      );
    }

    if (doc.y + 60 > limite()) doc.addPage();
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(12).fillColor('black').text(`Total: ${formatarMoeda(d.totalNota)}`, MARGEM, doc.y, { width: largura, align: 'right' });
    doc.moveDown(1.2);
    doc.font('Helvetica').fontSize(9).fillColor(CINZA).text('Preços e disponibilidade sujeitos a confirmação.', MARGEM, doc.y, { width: largura });
    doc.end();
  });
}
