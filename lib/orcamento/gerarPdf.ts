import { lerArquivo, salvarArquivo } from '../arquivos/armazenamento';
import { imagemDoProduto } from '../erp/imagem';
import { prisma } from '../prisma';
import { formatarTelefone } from '../telefone';
import { ErroOrcamento } from './carrinho';
import { gerarPdfOrcamento, nomeArquivoPdf } from './pdf';
import { numeroOrcamento, STATUS_PRONTOS } from './situacao';

/** O PDF não espera uma foto por mais do que isto: sai sem ela */
const ESPERA_FOTO_MS = 8000;
/** Foto maior que isto deixaria o PDF pesado para o WhatsApp */
const LIMITE_FOTO_PDF = 600 * 1024;

async function foto(empresaId: number, codigo: number): Promise<Buffer | null> {
  let relogio: NodeJS.Timeout | undefined;
  try {
    const limite = new Promise<null>((r) => (relogio = setTimeout(() => r(null), ESPERA_FOTO_MS)));
    const imagem = await Promise.race([imagemDoProduto(empresaId, String(codigo)), limite]);
    return imagem && imagem.dados.length <= LIMITE_FOTO_PDF ? imagem.dados : null;
  } catch {
    return null;
  } finally {
    clearTimeout(relogio);
  }
}

/** Gera o PDF com os valores guardados no orçamento, salva como arquivo da empresa e liga ao orçamento */
export async function gerarPdfDoOrcamento(orcamentoId: number, nomeInstalador?: string): Promise<number> {
  const o = await prisma.orcamento.findUniqueOrThrow({
    where: { id: orcamentoId },
    include: {
      itens: { orderBy: { ordem: 'asc' } },
      empresa: { select: { nome: true, cnpj: true } },
      numeroAutorizado: { select: { nome: true, telefone: true, endereco: true, filial: true, logo: true } },
    },
  });
  if (!STATUS_PRONTOS.includes(o.status) || (o.status !== 'SALVO' && !o.nunota)) throw new ErroOrcamento('Orçamento ainda não concluído: o PDF não é gerado.');
  const n = o.numeroAutorizado;
  const filial = n?.filial ?? (o.codEmp ? await prisma.filial.findFirst({ where: { empresaId: o.empresaId, codigo: String(o.codEmp) } }) : null);
  const numero = numeroOrcamento(o);
  const [logo, fotos] = await Promise.all([n?.logo ? lerArquivo(n.logo).catch(() => null) : null, Promise.all(o.itens.map((i) => foto(o.empresaId, i.codProd)))]);
  const pdf = await gerarPdfOrcamento({
    instalador: { nome: nomeInstalador ?? n?.nome ?? '', endereco: n?.endereco ?? null, telefone: n ? formatarTelefone(n.telefone) : null, logo },
    empresa: o.empresa,
    filial: filial ? { nome: filial.nome, endereco: [filial.endereco, filial.cidade, filial.uf].filter(Boolean).join(', ') || null } : null,
    numero,
    teste: o.teste,
    data: o.enviadoEm ?? o.criadoEm,
    validoAte: o.validoAte ?? o.criadoEm,
    clienteNome: o.clienteNome,
    clienteTelefone: o.clienteTelefone,
    itens: o.itens.map((i, ordem) => ({
      codProd: i.codProd,
      descricao: i.descricao,
      unidade: i.unidade,
      quantidade: i.quantidade.toNumber(),
      precoUnitario: i.precoUnitario?.toNumber() ?? 0,
      total: i.total?.toNumber() ?? 0,
      foto: fotos[ordem],
    })),
    total: o.totalNota?.toNumber() ?? 0,
  });
  const arquivo = await salvarArquivo({ empresaId: o.empresaId, dados: pdf, nome: nomeArquivoPdf(numero), mime: 'application/pdf', enviadoPorId: null });
  await prisma.orcamento.update({ where: { id: o.id }, data: { arquivoId: arquivo.id } });
  return arquivo.id;
}
