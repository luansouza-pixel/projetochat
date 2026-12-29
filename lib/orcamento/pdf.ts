import PDFDocument from 'pdfkit';
import { formatarMoeda, formatarQuantidade } from '../erp/mapear';
import { dataSankhya } from '../erp/orcamentoSankhya';
import { imagemSegura } from './imagemPdf';

// PDF do orçamento: marca e endereço do instalador no topo, itens com foto e preço. Só valores guardados no orçamento.

export type DadosPdfOrcamento = {
  instalador: { nome: string; endereco: string | null; telefone: string | null; logo: Buffer | null };
  /** Quem fornece os produtos (rodapé) */
  empresa: { nome: string; cnpj: string };
  filial: { nome: string; endereco: string | null } | null;
  numero: number;
  teste: boolean;
  data: Date;
  validoAte: Date;
  clienteNome: string | null;
  clienteTelefone?: string | null;
  itens: { codProd: number; descricao: string; unidade: string | null; quantidade: number; precoUnitario: number; total: number; foto?: Buffer | null }[];
  total: number;
};

export const nomeArquivoPdf = (numero: number) => `orcamento-${numero}.pdf`;

const cnpjFormatado = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

const MARGEM = 40;
const RODAPE = 42;
const LADO_FOTO = 40;
const CINZA = '#64748B';
const TINTA = '#0F172A';
const LINHA = '#E2E8F0';
const FUNDO = '#F1F5F9';

type Coluna = { titulo: string; largura: number; alinhar: 'left' | 'right' };

export function gerarPdfOrcamento(d: DadosPdfOrcamento, opcoes: { comprimir?: boolean } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: MARGEM,
      bufferPages: true,
      compress: opcoes.comprimir ?? true,
      info: { Title: `Orçamento nº ${d.numero}`, Author: d.instalador.nome || d.empresa.nome },
    });
    const partes: Buffer[] = [];
    doc.on('data', (p: Buffer) => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    const largura = doc.page.width - MARGEM * 2;
    const limite = doc.page.height - MARGEM - RODAPE;
    /** Desenha dentro da caixa, centralizado; imagem que não abre fica de fora */
    const imagem = (dados: Buffer | null | undefined, x: number, y: number, caixa: [number, number]) => {
      if (!dados || !imagemSegura(dados)) return false;
      doc.image(dados, x, y, { fit: caixa, align: 'center', valign: 'center' });
      return true;
    };

    // Topo: logo, nome, endereço e telefone do instalador
    const temLogo = imagem(d.instalador.logo, MARGEM, MARGEM, [110, 64]);
    const x = MARGEM + (temLogo ? 124 : 0);
    const larguraTexto = largura - (x - MARGEM);
    doc.font('Helvetica-Bold').fontSize(15).fillColor(TINTA).text(d.instalador.nome || d.empresa.nome, x, MARGEM + (temLogo ? 8 : 0), { width: larguraTexto });
    doc.font('Helvetica').fontSize(9.5).fillColor(CINZA);
    for (const linha of [d.instalador.endereco, d.instalador.telefone]) if (linha) doc.text(linha, x, doc.y + 2, { width: larguraTexto });
    let y = Math.max(doc.y, temLogo ? MARGEM + 64 : 0) + 14;
    doc.moveTo(MARGEM, y).lineTo(MARGEM + largura, y).strokeColor(LINHA).lineWidth(1).stroke();
    y += 16;

    // Número e datas
    doc.font('Helvetica-Bold').fontSize(18).fillColor(TINTA).text(`Orçamento nº ${d.numero}`, MARGEM, y, { width: largura - 190 });
    const depoisDoNumero = doc.y;
    doc.font('Helvetica').fontSize(9.5).fillColor(CINZA);
    doc.text(`Data: ${dataSankhya(d.data)}`, MARGEM + largura - 180, y + 1, { width: 180, align: 'right' });
    doc.text(`Válido até: ${dataSankhya(d.validoAte)}`, MARGEM + largura - 180, doc.y + 2, { width: 180, align: 'right' });
    y = Math.max(depoisDoNumero, doc.y) + 6;
    if (d.clienteNome || d.clienteTelefone) {
      doc.font('Helvetica').fontSize(10.5).fillColor(TINTA).text(`Cliente: ${[d.clienteNome, d.clienteTelefone].filter(Boolean).join(' · ')}`, MARGEM, y, { width: largura });
      y = doc.y + 6;
    }
    if (d.teste) {
      doc.rect(MARGEM, y, largura, 22).fill('#FDECEA');
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#B3261E').text('ORÇAMENTO DE TESTE — não vale como proposta', MARGEM, y + 6, { width: largura, align: 'center' });
      y += 28;
    }
    y += 8;

    // Itens. Sem nenhuma foto, a coluna some e a descrição ganha o espaço.
    const comFoto = d.itens.some((i) => i.foto && imagemSegura(i.foto));
    const colunas: Coluna[] = [
      { titulo: 'Código', largura: 50, alinhar: 'left' },
      { titulo: 'Produto', largura: comFoto ? 187 : 235, alinhar: 'left' },
      { titulo: 'Qtd.', largura: 74, alinhar: 'right' },
      { titulo: 'Unitário', largura: 74, alinhar: 'right' },
      { titulo: 'Total', largura: 82, alinhar: 'right' },
    ];
    const inicio = MARGEM + (comFoto ? LADO_FOTO + 8 : 0);
    const escrever = (valores: string[], topo: number, altura: number) => {
      let cx = inicio;
      valores.forEach((v, i) => {
        const w = colunas[i].largura - 8;
        doc.text(v, cx + 4, topo + (altura - doc.heightOfString(v, { width: w })) / 2, { width: w, align: colunas[i].alinhar });
        cx += colunas[i].largura;
      });
    };
    const cabecalho = () => {
      doc.rect(MARGEM, y, largura, 20).fill(FUNDO);
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(CINZA);
      escrever(colunas.map((c) => c.titulo), y, 21);
      y += 20;
    };
    cabecalho();
    for (const item of d.itens) {
      const valores = [
        String(item.codProd),
        item.descricao,
        `${formatarQuantidade(item.quantidade)}${item.unidade ? ` ${item.unidade}` : ''}`,
        formatarMoeda(item.precoUnitario),
        formatarMoeda(item.total),
      ];
      doc.font('Helvetica').fontSize(9.5);
      const altura = Math.max(comFoto ? LADO_FOTO + 8 : 22, ...valores.map((v, i) => doc.heightOfString(v, { width: colunas[i].largura - 8 }) + 10));
      if (y + altura > limite) {
        doc.addPage();
        y = MARGEM;
        cabecalho();
      }
      imagem(item.foto, MARGEM + 2, y + (altura - LADO_FOTO) / 2, [LADO_FOTO, LADO_FOTO]);
      doc.font('Helvetica').fontSize(9.5).fillColor(TINTA);
      escrever(valores, y, altura);
      y += altura;
      doc.moveTo(MARGEM, y).lineTo(MARGEM + largura, y).strokeColor(LINHA).lineWidth(0.5).stroke();
    }

    if (y + 70 > limite) {
      doc.addPage();
      y = MARGEM;
    }
    y += 12;
    doc.rect(MARGEM + largura - 230, y, 230, 32).fill(FUNDO);
    doc.font('Helvetica-Bold').fontSize(13).fillColor(TINTA).text(`Total: ${formatarMoeda(d.total)}`, MARGEM + largura - 222, y + 10, { width: 214, align: 'right' });
    doc.font('Helvetica').fontSize(9).fillColor(CINZA).text('Preços e disponibilidade sujeitos a confirmação.', MARGEM, y + 11, { width: largura - 250 });

    // Rodapé de todas as páginas. Sem margem inferior enquanto escreve: senão o pdfkit abriria outra página.
    const fornecedor = [`Fornecedor: ${d.empresa.nome}`, `CNPJ ${cnpjFormatado(d.empresa.cnpj)}`, d.filial && [d.filial.nome, d.filial.endereco].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
    const { count } = doc.bufferedPageRange();
    for (let p = 0; p < count; p++) {
      doc.switchToPage(p);
      doc.page.margins.bottom = 0;
      const topo = doc.page.height - MARGEM - 18;
      doc.font('Helvetica').fontSize(8).fillColor(CINZA);
      doc.text(fornecedor, MARGEM, topo, { width: largura - 80, height: 20, ellipsis: true });
      doc.text(`Página ${p + 1} de ${count}`, MARGEM + largura - 75, topo, { width: 75, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}
