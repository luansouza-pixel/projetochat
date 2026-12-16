import { Prisma, type Orcamento } from '@prisma/client';
import { decifrarCredenciais } from '../erp/consultar';
import { lerConfig } from '../erp/mapear';
import { incluirNotaOrcamento, lerTotaisNota, procurarNotaPorMarca } from '../erp/orcamentoSankhya';
import { situacaoParceiroSankhya } from '../erp/parceiro';
import { ErroConexaoErp, ErroErp } from '../erp/tipos';
import { prisma } from '../prisma';
import { ErroOrcamento } from './carrinho';

// "Confirmar" do orçamento: grava a nota no Sankhya uma vez só e guarda o que o Sankhya calculou.
// - A reserva RASCUNHO/ERRO → ENVIANDO (updateMany) impede duas gravações ao mesmo tempo.
// - ENVIANDO parado há mais de 5 minutos (o painel caiu no meio) pode ser retomado.
// - O NUNOTA é guardado assim que o Sankhya devolve; nova tentativa só lê os totais.
// - Qualquer sinal de tentativa anterior, ou a conexão caindo na gravação, faz procurar a nota pela marca
//   "FutureChat #<id>" (do mesmo parceiro e TOP) antes de gravar de novo.

const DIA_MS = 24 * 3600 * 1000;
export const ENVIANDO_PARADO_MS = 5 * 60 * 1000;

export const marcaOrcamento = (id: number) => `FutureChat #${id}`;

/** Código do Sankhya a partir do código da filial do painel (só se for numérico) */
const codEmpDaFilial = (codigo: string | null | undefined) => (codigo && /^\d{1,6}$/.test(codigo.trim()) ? Number(codigo.trim()) : null);

export async function confirmarOrcamento(orcamentoId: number, agora: Date): Promise<Orcamento> {
  const antes = await prisma.orcamento.findUnique({ where: { id: orcamentoId }, select: { status: true } });
  const parado = new Date(agora.getTime() - ENVIANDO_PARADO_MS);
  const { count } = await prisma.orcamento.updateMany({
    where: { id: orcamentoId, OR: [{ status: { in: ['RASCUNHO', 'ERRO'] } }, { status: 'ENVIANDO', atualizadoEm: { lt: parado } }] },
    data: { status: 'ENVIANDO' },
  });
  // Outra confirmação já está gravando (ou já gravou): não chama o Sankhya de novo
  if (!count) return prisma.orcamento.findUniqueOrThrow({ where: { id: orcamentoId } });

  try {
    return await gravar(orcamentoId, agora, antes?.status === 'ENVIANDO');
  } catch (e) {
    const mensagem = e instanceof ErroErp || e instanceof ErroOrcamento ? e.message : `Falha inesperada ao gravar o orçamento: ${(e as Error).message}`;
    await prisma.orcamento.update({ where: { id: orcamentoId }, data: { status: 'ERRO', erro: mensagem.slice(0, 500) } });
    throw e instanceof ErroErp || e instanceof ErroOrcamento ? e : new ErroErp(mensagem);
  }
}

async function gravar(orcamentoId: number, agora: Date, retomandoEnviando: boolean): Promise<Orcamento> {
  const o = await prisma.orcamento.findUniqueOrThrow({
    where: { id: orcamentoId },
    include: {
      itens: { orderBy: { ordem: 'asc' } },
      numeroAutorizado: { select: { codParc: true, filial: { select: { codigo: true } }, vendedor: { select: { codVendSankhya: true, ativo: true } } } },
    },
  });
  if (!o.itens.length) throw new ErroOrcamento('O orçamento não tem itens.');
  const codParc = o.numeroAutorizado?.codParc ?? o.codParc;
  if (!codParc) throw new ErroOrcamento('O cadastro deste número não está ligado a um parceiro do Sankhya.');

  const integracao = await prisma.integracaoErp.findUnique({ where: { empresaId: o.empresaId } });
  if (!integracao || !integracao.ativo || integracao.tipo !== 'SANKHYA') throw new ErroOrcamento('A integração com o Sankhya não está ligada (Configurações → Integração ERP).');
  const config = lerConfig(integracao.config);
  const cred = decifrarCredenciais(integracao.credenciais);
  const p = config.sankhya.orcamento;

  const top = p.modoTeste ? p.topTeste : p.topOrcamento;
  if (!top) throw new ErroOrcamento(p.modoTeste ? 'Configure a TOP de teste em Integração ERP.' : 'Configure a TOP de orçamento em Integração ERP.');
  const codEmp = codEmpDaFilial(o.numeroAutorizado?.filial?.codigo) ?? p.empresaPadrao;
  if (!codEmp) throw new ErroOrcamento('Configure a empresa padrão do orçamento (CODEMP) em Integração ERP.');

  let nunota = o.nunota;
  if (!nunota) {
    // O parceiro pode ter sido inativado enquanto o carrinho era montado: pergunta de novo, sem a resposta guardada.
    // Sem resposta do Sankhya não grava (nada de nota para parceiro que não deu para conferir).
    const situacao = await situacaoParceiroSankhya(o.empresaId, config, cred, codParc, { semCache: true });
    if (situacao === 'inativo') throw new ErroOrcamento('Parceiro inativo ou bloqueado no Sankhya.');
    if (situacao === 'desconhecido') throw new ErroErp('Não foi possível conferir o parceiro no Sankhya.');

    const marca = marcaOrcamento(o.id);
    const procurar = () => procurarNotaPorMarca(o.empresaId, config, cred, marca, { codParc, top });
    // Tentativa anterior que pode ter gravado (erro ou ENVIANDO parado): procura antes de gravar de novo
    if (o.erro || retomandoEnviando) nunota = await procurar();
    if (!nunota) {
      const vendedor = o.numeroAutorizado?.vendedor;
      try {
        ({ nunota } = await incluirNotaOrcamento(o.empresaId, config, cred, {
          codParc,
          codEmp,
          codVend: vendedor?.ativo ? vendedor.codVendSankhya : null,
          top,
          tipoNegociacao: p.tipoNegociacao,
          natureza: p.natureza,
          centroResultado: p.centroResultado,
          observacao: `${marca} - Orçamento pelo WhatsApp${p.modoTeste ? ' (TESTE)' : ''}${o.clienteNome ? `. Cliente: ${o.clienteNome}` : ''}`,
          itens: o.itens.map((i) => ({ codProd: i.codProd, quantidade: Number(i.quantidade), unidade: i.unidade })),
        }));
      } catch (e) {
        // A conexão caiu: o Sankhya pode ter gravado. Procura já, antes de declarar erro.
        if (!(e instanceof ErroConexaoErp)) throw e;
        nunota = await procurar().catch(() => null);
        if (!nunota) throw e;
      }
    }
    // Guardado antes de ler os totais: se a leitura falhar, a próxima tentativa não grava de novo
    await prisma.orcamento.update({ where: { id: o.id }, data: { nunota, codParc, codEmp, teste: p.modoTeste } });
  }

  const totais = await lerTotaisNota(o.empresaId, config, cred, nunota);
  const precos = new Map(totais.itens.map((i) => [i.codProd, i]));
  return prisma.$transaction(async (tx) => {
    for (const item of o.itens) {
      const calculado = precos.get(item.codProd);
      if (!calculado) continue;
      await tx.orcamentoItem.update({
        where: { id: item.id },
        data: { precoUnitario: new Prisma.Decimal(calculado.precoUnitario), total: new Prisma.Decimal(calculado.total) },
      });
    }
    return tx.orcamento.update({
      where: { id: o.id },
      data: {
        status: 'ENVIADO',
        nunota,
        codParc,
        codEmp,
        teste: p.modoTeste,
        totalProdutos: new Prisma.Decimal(totais.totalProdutos),
        totalNota: new Prisma.Decimal(totais.totalNota),
        validoAte: new Date(agora.getTime() + p.validadeDias * DIA_MS),
        enviadoEm: agora,
        erro: null,
      },
    });
  });
}
