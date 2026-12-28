import { salvarArquivo } from '../arquivos/armazenamento';
import { consultarErp } from '../erp/consultar';
import { formatarMoeda, formatarQuantidade, lerConfig, tabelaDoEstado, textoProduto } from '../erp/mapear';
import { dataSankhya } from '../erp/orcamentoSankhya';
import { ErroErp, type ProdutoErp } from '../erp/tipos';
import { normalizar, textoListaProdutos, TEXTO_INVALIDO, type FimOrcamento } from '../fluxo/motor';
import type { PassoMeusOrcamentos, PassoOrcamento, ProdutoConsulta } from '../fluxo/tipos';
import { prisma } from '../prisma';
import { abrirCarrinho, adicionarItem, cancelarCarrinho, carrinhoAberto, ErroOrcamento, LIMITE_ITENS } from './carrinho';
import { confirmarOrcamento } from './confirmar';
import { gerarPdfOrcamento, nomeArquivoPdf } from './pdf';

// Passos "Orçamento" e "Meus orçamentos" do fluxo do bot. O motor (puro) só entrega a conversa a este módulo,
// que usa o banco (carrinho em Orcamento RASCUNHO) e o ERP. Na simulação nada é gravado: o carrinho fica no subestado.

export const TEXTOS_ORCAMENTO = {
  pedirProduto: 'Vamos montar seu orçamento. Digite o código ou o nome do produto:',
  pedirOutroProduto: 'Digite o código ou o nome do próximo produto:',
  quantidadeInvalida: 'Quantidade inválida. Digite só o número (ex.: 10 ou 2,5).',
  opcoesMais: 'O que deseja fazer?\n1. Adicionar outro produto\n2. Finalizar\n3. Ver itens\n4. Cancelar',
  pedirCliente: 'Qual o nome do seu cliente? (vai no orçamento)',
  pedirTelefone: 'Telefone do cliente (opcional). Digite o número com DDD ou *pular*.',
  telefoneInvalido: 'Telefone inválido. Digite o número com DDD (ex.: 66 99999-0000) ou *pular*.',
  avisoPrecos: 'Os preços são calculados pela sua tabela no Sankhya ao confirmar.',
  opcoesResumo: '1. Confirmar\n2. Voltar aos itens\n3. Cancelar',
  vazio: 'O orçamento ainda não tem itens.',
  cancelado: 'Orçamento cancelado.',
  semParceiro: 'Para montar orçamento, seu cadastro precisa estar ligado ao Sankhya. Vou chamar seu vendedor.',
  naoLiberado: 'Orçamentos pelo WhatsApp ainda não estão liberados. Vou chamar seu vendedor.',
  consultaIndisponivel: 'O sistema de consulta de produtos está indisponível no momento. Vou chamar seu vendedor.',
  erroGravar: 'Não consegui gravar o orçamento agora. Vou chamar seu vendedor.',
  parceiroIndisponivel: 'Não consegui conferir seu cadastro no Sankhya agora. Vou chamar seu vendedor.',
  gravando: 'Seu orçamento já está sendo gravado. Aguarde um instante.',
  semPdf: 'O orçamento foi gravado, mas não consegui gerar o PDF agora. Seu vendedor pode reenviar.',
  simulacao: '(simulação: o orçamento não é gravado no Sankhya)',
  simulacaoMeus: '(simulação: aqui aparecem os últimos 5 orçamentos enviados do número)',
  semOrcamentos: 'Você ainda não tem orçamentos enviados.',
};

export type SaidaOrcamento = string | { documentoArquivoId: number; legenda: string };

type ProdutoCarrinho = ProdutoConsulta & { estoque: number | null };
type ItemSimulado = { codProd: number; descricao: string; unidade: string | null; quantidade: number };

type Etapa = 'retomar' | 'retentar' | 'buscar' | 'escolher' | 'quantidade' | 'mais' | 'cliente_nome' | 'cliente_telefone' | 'resumo' | 'meus_lista' | 'meus_acao';

/** Onde a conversa está dentro do passo (guardado em EstadoFluxo.orcamento) */
export type SubestadoOrcamento = {
  etapa: Etapa;
  orcamentoId?: number;
  produtos?: ProdutoCarrinho[];
  produto?: ProdutoCarrinho;
  ids?: number[];
  /** Simulação: o carrinho fica aqui, nunca no banco */
  sim?: { itens: ItemSimulado[]; cliente?: string; telefone?: string | null };
};

export type AutorizadoOrcamento = { id: number; nome: string; codParc: number | null; testador: boolean; filialId: number | null; vendedorId: number | null; /** Estado da filial: define a tabela do preço de referência */ uf: string | null };

export type EntradaOrcamento = {
  conversaId: number;
  empresaId: number;
  autorizado: AutorizadoOrcamento;
  passo: PassoOrcamento | PassoMeusOrcamentos;
  /** undefined = acabou de entrar no passo */
  texto?: string;
  variaveis: Record<string, string>;
  subestado?: unknown;
  agora: Date;
  simulacao?: boolean;
};

export type ResultadoOrcamento = { saidas: SaidaOrcamento[]; subestado?: SubestadoOrcamento; fim?: FimOrcamento; /** Tentou gravar no Sankhya: o cliente precisa saber o resultado mesmo que a equipe assuma no meio */ gravacao?: boolean };

const ddmm = (d: Date | null | undefined) => (d ? dataSankhya(d).slice(0, 5) : '');
const qtdTexto = (q: number, unidade: string | null) => `${formatarQuantidade(q)}${unidade ? ` ${unidade}` : ''}`;
const linhasItens = (itens: ItemSimulado[]) => itens.map((i) => `${qtdTexto(i.quantidade, i.unidade)} - ${i.descricao}`).join('\n');

function lerSubestado(valor: unknown): SubestadoOrcamento | null {
  const s = valor as SubestadoOrcamento | null;
  return s && typeof s === 'object' && typeof s.etapa === 'string' ? s : null;
}

/** Quantidade digitada: 10, 2,5 ou 2.5 (até 3 casas). Outra coisa é inválida. */
export function lerQuantidade(texto: string): number | null {
  const t = texto.trim();
  if (!/^\d{1,6}([.,]\d{1,3})?$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return n > 0 ? n : null;
}

/** Simulação: só aceita o subestado que ela mesma cria (carrinho em sim, sem orçamento do banco) */
const subestadoDeSimulacao = (s: SubestadoOrcamento | null) =>
  s && s.sim && Array.isArray(s.sim.itens) && s.orcamentoId === undefined && ['buscar', 'escolher', 'quantidade', 'mais', 'cliente_nome', 'cliente_telefone', 'resumo'].includes(s.etapa) ? s : null;

export async function conduzirOrcamento(e: EntradaOrcamento): Promise<ResultadoOrcamento> {
  if (e.passo.tipo === 'meus_orcamentos') return conduzirMeusOrcamentos(e);
  const lido = lerSubestado(e.subestado);
  // O subestado da simulação vem do navegador: nunca pode apontar para um orçamento gravado
  const sub = e.simulacao ? subestadoDeSimulacao(lido) : lido;
  if (e.texto === undefined || !sub) return entrar(e as EntradaOrcamento & { passo: PassoOrcamento });
  return responder(e as EntradaOrcamento & { passo: PassoOrcamento }, sub, e.texto.trim());
}

// ---------- Orçamento ----------

async function entrar(e: EntradaOrcamento & { passo: PassoOrcamento }): Promise<ResultadoOrcamento> {
  const escolhido = e.variaveis.produtoEscolhido;
  if (e.simulacao) {
    const sub: SubestadoOrcamento = { etapa: 'buscar', sim: { itens: [] } };
    if (escolhido) return selecionarPorCodigo(e, sub, escolhido);
    return { saidas: [TEXTOS_ORCAMENTO.pedirProduto], subestado: sub };
  }

  const vendedor = (motivo: string, texto: string): ResultadoOrcamento => ({ saidas: [texto], fim: { transferir: motivo } });
  if (!e.autorizado.codParc) return vendedor('Número sem parceiro do Sankhya (codParc): orçamento pelo WhatsApp indisponível.', TEXTOS_ORCAMENTO.semParceiro);
  const integracao = await prisma.integracaoErp.findUnique({ where: { empresaId: e.empresaId } });
  if (!integracao || !integracao.ativo || integracao.tipo !== 'SANKHYA') return vendedor('Integração com o Sankhya desligada: orçamento pelo WhatsApp indisponível.', TEXTOS_ORCAMENTO.naoLiberado);
  if (lerConfig(integracao.config).sankhya.orcamento.modoTeste && !e.autorizado.testador) {
    return vendedor('Orçamento pelo WhatsApp em modo de teste: este número não está marcado como testador.', TEXTOS_ORCAMENTO.naoLiberado);
  }

  // Último orçamento que não chegou a ser gravado (erro ou gravação interrompida): oferece tentar de novo
  const pendente = escolhido
    ? null
    : await prisma.orcamento.findFirst({
        // conversaId: null = feito pelo painel; o WhatsApp não mexe nele
        where: { empresaId: e.empresaId, numeroAutorizadoId: e.autorizado.id, status: { in: ['ERRO', 'ENVIANDO'] }, conversaId: { not: null } },
        orderBy: { id: 'desc' },
        include: { _count: { select: { itens: true } } },
      });
  if (pendente) {
    const n = pendente._count.itens;
    return {
      saidas: [`Seu último orçamento (${n} ${n === 1 ? 'item' : 'itens'}) não foi gravado no Sankhya.\n1. Tentar gravar de novo\n2. Começar outro`],
      subestado: { etapa: 'retentar', orcamentoId: pendente.id },
    };
  }

  const aberto = await carrinhoAberto(e.empresaId, e.autorizado.id, { soWhatsApp: true });
  if (aberto && aberto.itens.length && !escolhido) {
    const n = aberto.itens.length;
    return {
      saidas: [`Você tem um orçamento em aberto com ${n} ${n === 1 ? 'item' : 'itens'}.\n1. Continuar\n2. Começar outro`],
      subestado: { etapa: 'retomar', orcamentoId: aberto.id },
    };
  }
  const carrinho = aberto ?? (await abrirCarrinho({ empresaId: e.empresaId, numeroAutorizadoId: e.autorizado.id, conversaId: e.conversaId, codParc: e.autorizado.codParc }));
  if (aberto && aberto.conversaId !== e.conversaId) await prisma.orcamento.update({ where: { id: aberto.id }, data: { conversaId: e.conversaId } });
  const sub: SubestadoOrcamento = { etapa: 'buscar', orcamentoId: carrinho.id };
  if (escolhido) return selecionarPorCodigo(e, sub, escolhido);
  return { saidas: [TEXTOS_ORCAMENTO.pedirProduto], subestado: sub };
}

async function responder(e: EntradaOrcamento & { passo: PassoOrcamento }, sub: SubestadoOrcamento, texto: string): Promise<ResultadoOrcamento> {
  const numero = /^\d{1,2}$/.test(texto) ? Number(texto) : null;
  switch (sub.etapa) {
    case 'retentar':
      if (numero === 1) return confirmar(e, { etapa: 'resumo', orcamentoId: sub.orcamentoId });
      if (numero === 2) {
        await cancelarCarrinho(sub.orcamentoId!, e.empresaId);
        // Sem o pendente, a entrada segue normal (carrinho em aberto ou um novo)
        return entrar({ ...e, texto: undefined, variaveis: { ...e.variaveis, produtoEscolhido: '' } });
      }
      return { saidas: [`${TEXTO_INVALIDO}\n1. Tentar gravar de novo\n2. Começar outro`], subestado: sub };

    case 'retomar':
      if (numero === 1) return mostrarMais(e, { etapa: 'mais', orcamentoId: sub.orcamentoId }, []);
      if (numero === 2) {
        await cancelarCarrinho(sub.orcamentoId!, e.empresaId);
        const novo = await abrirCarrinho({ empresaId: e.empresaId, numeroAutorizadoId: e.autorizado.id, conversaId: e.conversaId, codParc: e.autorizado.codParc });
        return { saidas: [TEXTOS_ORCAMENTO.pedirProduto], subestado: { etapa: 'buscar', orcamentoId: novo.id } };
      }
      return { saidas: [`${TEXTO_INVALIDO}\n1. Continuar\n2. Começar outro`], subestado: sub };

    case 'buscar':
      if (!texto) return { saidas: [TEXTOS_ORCAMENTO.pedirOutroProduto], subestado: sub };
      return buscar(e, sub, texto);

    case 'escolher': {
      const produtos = sub.produtos ?? [];
      if (numero === null) return buscar(e, sub, texto);
      const p = produtos[numero - 1];
      if (!p) return { saidas: [`${TEXTO_INVALIDO}\n\n${textoListaProdutos(produtos)}`], subestado: sub };
      return pedirQuantidade(sub, p);
    }

    case 'quantidade': {
      const q = lerQuantidade(texto);
      const p = sub.produto!;
      if (q === null) return { saidas: [TEXTOS_ORCAMENTO.quantidadeInvalida], subestado: sub };
      const item = { codProd: Number(p.codigo), descricao: p.nome, unidade: p.unidade, quantidade: q };
      try {
        await adicionar(sub, e.simulacao, item, e.empresaId);
      } catch (erro) {
        if (!(erro instanceof ErroOrcamento)) throw erro;
        return mostrarMais(e, { ...sub, etapa: 'mais', produto: undefined }, [erro.message]);
      }
      const aviso = p.estoque !== null && q > p.estoque ? `\nAtenção: acima do estoque disponível (${qtdTexto(p.estoque, p.unidade)}).` : '';
      return mostrarMais(e, { ...sub, etapa: 'mais', produto: undefined, produtos: undefined }, [`Adicionado: ${qtdTexto(q, p.unidade)} de ${p.nome}.${aviso}`]);
    }

    case 'mais':
      if (numero === 1) return { saidas: [TEXTOS_ORCAMENTO.pedirOutroProduto], subestado: { ...sub, etapa: 'buscar' } };
      if (numero === 2) {
        if (!(await itensDo(sub, e.simulacao)).length) return { saidas: [`${TEXTOS_ORCAMENTO.vazio} ${TEXTOS_ORCAMENTO.pedirOutroProduto}`], subestado: { ...sub, etapa: 'buscar' } };
        return { saidas: [TEXTOS_ORCAMENTO.pedirCliente], subestado: { ...sub, etapa: 'cliente_nome' } };
      }
      if (numero === 3) return mostrarMais(e, sub, [`Itens do orçamento:\n${linhasItens(await itensDo(sub, e.simulacao)) || '(nenhum)'}`]);
      if (numero === 4) return cancelar(sub, e.simulacao, e.empresaId);
      return { saidas: [`${TEXTO_INVALIDO}\n\n${TEXTOS_ORCAMENTO.opcoesMais}`], subestado: sub };

    case 'cliente_nome': {
      const nome = texto.replace(/\s+/g, ' ').slice(0, 120);
      if (nome.length < 2) return { saidas: [TEXTOS_ORCAMENTO.pedirCliente], subestado: sub };
      await definirCliente(sub, e.simulacao, { clienteNome: nome });
      return { saidas: [TEXTOS_ORCAMENTO.pedirTelefone], subestado: { ...sub, etapa: 'cliente_telefone' } };
    }

    case 'cliente_telefone': {
      let telefone: string | null;
      if (normalizar(texto) === 'pular') telefone = null;
      else {
        const digitos = texto.replace(/\D/g, '');
        if (digitos.length < 10 || digitos.length > 13) return { saidas: [TEXTOS_ORCAMENTO.telefoneInvalido], subestado: sub };
        telefone = digitos;
      }
      await definirCliente(sub, e.simulacao, { clienteTelefone: telefone });
      const proximo = { ...sub, etapa: 'resumo' as const };
      return { saidas: [await textoResumo(proximo, e.simulacao)], subestado: proximo };
    }

    case 'resumo':
      if (numero === 1) return confirmar(e, sub);
      if (numero === 2) return mostrarMais(e, { ...sub, etapa: 'mais' }, [`Itens do orçamento:\n${linhasItens(await itensDo(sub, e.simulacao))}`]);
      if (numero === 3) return cancelar(sub, e.simulacao, e.empresaId);
      return { saidas: [`${TEXTO_INVALIDO}\n\n${TEXTOS_ORCAMENTO.opcoesResumo}`], subestado: sub };

    default:
      return entrar(e);
  }
}

/** Busca no ERP: nenhum → pede outro; um → quantidade; vários → lista numerada */
async function buscar(e: EntradaOrcamento & { passo: PassoOrcamento }, sub: SubestadoOrcamento, texto: string): Promise<ResultadoOrcamento> {
  let produtos: ProdutoCarrinho[];
  try {
    produtos = await produtosDoErp(e, texto);
  } catch (erro) {
    if (!(erro instanceof ErroErp)) throw erro;
    return { saidas: [TEXTOS_ORCAMENTO.consultaIndisponivel], fim: { transferir: `Consulta ao ERP falhou durante o orçamento: ${erro.message}` } };
  }
  if (!produtos.length) return { saidas: [`Não encontrei produto para "${texto}". Tente outro código ou nome.`], subestado: { ...sub, etapa: 'buscar' } };
  if (produtos.length === 1) return pedirQuantidade(sub, produtos[0]);
  return { saidas: [textoListaProdutos(produtos)], subestado: { ...sub, etapa: 'escolher', produtos } };
}

async function produtosDoErp(e: EntradaOrcamento & { passo: PassoOrcamento }, busca: string): Promise<ProdutoCarrinho[]> {
  const { produtos, config } = await consultarErp(e.empresaId, busca);
  const tabela = tabelaDoEstado(config.tabelas, e.passo.tabela, e.autorizado.uf);
  return produtos.map((p: ProdutoErp) => ({ codigo: p.codigo, nome: p.nome, unidade: p.unidade, estoque: p.estoque, detalhe: textoProduto(p, tabela) }));
}

/** Produto vindo de "Adicionar ao orçamento" na consulta: busca pelo código exato */
async function selecionarPorCodigo(e: EntradaOrcamento & { passo: PassoOrcamento }, sub: SubestadoOrcamento, codigo: string): Promise<ResultadoOrcamento> {
  try {
    const p = (await produtosDoErp(e, codigo)).find((x) => x.codigo === codigo);
    if (p) return pedirQuantidade(sub, p);
  } catch (erro) {
    if (!(erro instanceof ErroErp)) throw erro;
  }
  return { saidas: [TEXTOS_ORCAMENTO.pedirProduto], subestado: { ...sub, etapa: 'buscar' } };
}

function pedirQuantidade(sub: SubestadoOrcamento, p: ProdutoCarrinho): ResultadoOrcamento {
  return { saidas: [`${p.detalhe}\n\nQuantos ${p.unidade ?? 'unidades'} de *${p.nome}*?`], subestado: { ...sub, etapa: 'quantidade', produto: p, produtos: undefined } };
}

async function mostrarMais(e: EntradaOrcamento, sub: SubestadoOrcamento, antes: string[]): Promise<ResultadoOrcamento> {
  const texto = [...antes, TEXTOS_ORCAMENTO.opcoesMais].join('\n\n');
  return { saidas: [texto], subestado: { ...sub, etapa: 'mais' } };
}

async function cancelar(sub: SubestadoOrcamento, simulacao: boolean | undefined, empresaId: number): Promise<ResultadoOrcamento> {
  if (!simulacao && sub.orcamentoId) await cancelarCarrinho(sub.orcamentoId, empresaId);
  return { saidas: [TEXTOS_ORCAMENTO.cancelado], fim: 'menu' };
}

async function adicionar(sub: SubestadoOrcamento, simulacao: boolean | undefined, item: ItemSimulado, empresaId: number) {
  if (!simulacao) return adicionarItem(sub.orcamentoId!, item, empresaId);
  if (!Number.isFinite(item.quantidade) || item.quantidade <= 0) throw new ErroOrcamento('Quantidade inválida.');
  const itens = sub.sim!.itens;
  const existente = itens.find((i) => i.codProd === item.codProd);
  if (existente) existente.quantidade += item.quantidade;
  else if (itens.length >= LIMITE_ITENS) throw new ErroOrcamento(`Limite de ${LIMITE_ITENS} itens por orçamento.`);
  else itens.push(item);
}

async function itensDo(sub: SubestadoOrcamento, simulacao?: boolean): Promise<ItemSimulado[]> {
  if (simulacao) return sub.sim?.itens ?? [];
  const itens = await prisma.orcamentoItem.findMany({ where: { orcamentoId: sub.orcamentoId! }, orderBy: { ordem: 'asc' } });
  return itens.map((i) => ({ codProd: i.codProd, descricao: i.descricao, unidade: i.unidade, quantidade: i.quantidade.toNumber() }));
}

async function definirCliente(sub: SubestadoOrcamento, simulacao: boolean | undefined, d: { clienteNome?: string; clienteTelefone?: string | null }) {
  if (simulacao) {
    if (d.clienteNome !== undefined) sub.sim!.cliente = d.clienteNome;
    if (d.clienteTelefone !== undefined) sub.sim!.telefone = d.clienteTelefone;
    return;
  }
  await prisma.orcamento.updateMany({ where: { id: sub.orcamentoId!, status: 'RASCUNHO' }, data: d });
}

async function textoResumo(sub: SubestadoOrcamento, simulacao?: boolean): Promise<string> {
  let cliente: string | null | undefined;
  let telefone: string | null | undefined;
  if (simulacao) ({ cliente, telefone } = sub.sim ?? { itens: [] });
  else {
    const o = await prisma.orcamento.findUniqueOrThrow({ where: { id: sub.orcamentoId! }, select: { clienteNome: true, clienteTelefone: true } });
    cliente = o.clienteNome;
    telefone = o.clienteTelefone;
  }
  return [
    `Resumo do orçamento\nCliente: ${cliente ?? ''}${telefone ? ` (${telefone})` : ''}`,
    linhasItens(await itensDo(sub, simulacao)),
    TEXTOS_ORCAMENTO.avisoPrecos,
    TEXTOS_ORCAMENTO.opcoesResumo,
  ].join('\n\n');
}

async function confirmar(e: EntradaOrcamento & { passo: PassoOrcamento }, sub: SubestadoOrcamento): Promise<ResultadoOrcamento> {
  if (e.simulacao) return { saidas: [TEXTOS_ORCAMENTO.simulacao], fim: 'proximo' };
  const id = sub.orcamentoId!;
  let o;
  try {
    o = await confirmarOrcamento(id, e.agora);
  } catch (erro) {
    const gravado = await prisma.orcamento.findUnique({ where: { id }, select: { erro: true } });
    const motivo = gravado?.erro ?? (erro as Error).message;
    return {
      gravacao: true,
      saidas: [TEXTOS_ORCAMENTO.erroGravar],
      fim: { transferir: `Orçamento #${id} com erro: ${motivo}. Pode ter sido gravado: procure "FutureChat #${id}" no Sankhya antes de refazer.` },
    };
  }
  // Outra mensagem já está gravando este orçamento
  if (o.status !== 'ENVIADO' || !o.nunota) return { saidas: [TEXTOS_ORCAMENTO.gravando], subestado: sub };

  const saidas: SaidaOrcamento[] = [`Orçamento nº ${o.nunota} gravado no Sankhya.\nTotal: ${formatarMoeda(Number(o.totalNota ?? 0))}`];
  const arquivoId = o.arquivoId ?? (await gerarPdfDoOrcamento(id, e.autorizado.nome).catch((erro) => (console.error('[orcamento] PDF:', (erro as Error).message), null)));
  if (arquivoId) saidas.push({ documentoArquivoId: arquivoId, legenda: `Orçamento nº ${o.nunota} válido até ${ddmm(o.validoAte)}. Encaminhe ao seu cliente.` });
  else saidas.push(TEXTOS_ORCAMENTO.semPdf);
  return { saidas, fim: 'proximo', gravacao: true };
}

/** Gera o PDF com os valores gravados (os do Sankhya), salva como arquivo da empresa e liga ao orçamento */
export async function gerarPdfDoOrcamento(orcamentoId: number, instalador: string): Promise<number> {
  const o = await prisma.orcamento.findUniqueOrThrow({
    where: { id: orcamentoId },
    include: { itens: { orderBy: { ordem: 'asc' } }, empresa: { select: { nome: true, cnpj: true } }, numeroAutorizado: { select: { filial: true } } },
  });
  if (!o.nunota || o.status !== 'ENVIADO') throw new ErroOrcamento('Orçamento sem número do Sankhya: o PDF não é gerado.');
  const filial = o.numeroAutorizado?.filial ?? (o.codEmp ? await prisma.filial.findFirst({ where: { empresaId: o.empresaId, codigo: String(o.codEmp) } }) : null);
  const pdf = await gerarPdfOrcamento({
    empresa: o.empresa,
    filial: filial ? { nome: filial.nome, endereco: [filial.endereco, filial.cidade, filial.uf].filter(Boolean).join(', ') || null, telefone: null } : null,
    nunota: o.nunota,
    teste: o.teste,
    data: o.enviadoEm ?? o.criadoEm,
    validoAte: o.validoAte ?? o.criadoEm,
    instalador,
    clienteNome: o.clienteNome ?? '',
    clienteTelefone: o.clienteTelefone,
    itens: o.itens.map((i) => ({
      codProd: i.codProd,
      descricao: i.descricao,
      unidade: i.unidade,
      quantidade: i.quantidade.toNumber(),
      precoUnitario: i.precoUnitario?.toNumber() ?? 0,
      total: i.total?.toNumber() ?? 0,
    })),
    totalNota: o.totalNota?.toNumber() ?? 0,
  });
  const arquivo = await salvarArquivo({ empresaId: o.empresaId, dados: pdf, nome: nomeArquivoPdf(o.nunota), mime: 'application/pdf', enviadoPorId: null });
  await prisma.orcamento.update({ where: { id: o.id }, data: { arquivoId: arquivo.id } });
  return arquivo.id;
}

// ---------- Meus orçamentos ----------

async function ultimosEnviados(e: EntradaOrcamento) {
  return prisma.orcamento.findMany({
    where: { empresaId: e.empresaId, numeroAutorizadoId: e.autorizado.id, status: 'ENVIADO' },
    orderBy: { enviadoEm: 'desc' },
    take: 5,
  });
}

type Enviado = Awaited<ReturnType<typeof ultimosEnviados>>[number];

const textoLista = (lista: Enviado[]) =>
  `Seus últimos orçamentos:\n${lista
    .map((o, i) => `${i + 1}. Nº ${o.nunota} - ${ddmm(o.enviadoEm)} - ${formatarMoeda(o.totalNota?.toNumber() ?? 0)} - válido até ${ddmm(o.validoAte)}`)
    .join('\n')}\n\nResponda com o número.`;

const opcoesDoEnviado = (nunota: number | null) => `Orçamento nº ${nunota}:\n1. Reenviar PDF\n2. Quero fechar pedido\n3. Menu`;

async function conduzirMeusOrcamentos(e: EntradaOrcamento): Promise<ResultadoOrcamento> {
  if (e.simulacao) return { saidas: [TEXTOS_ORCAMENTO.simulacaoMeus], fim: 'proximo' };
  const sub = lerSubestado(e.subestado);
  const texto = (e.texto ?? '').trim();
  const numero = /^\d{1,2}$/.test(texto) ? Number(texto) : null;

  if (e.texto === undefined || !sub) {
    const lista = await ultimosEnviados(e);
    if (!lista.length) return { saidas: [TEXTOS_ORCAMENTO.semOrcamentos], fim: 'proximo' };
    return { saidas: [textoLista(lista)], subestado: { etapa: 'meus_lista', ids: lista.map((o) => o.id) } };
  }

  if (sub.etapa === 'meus_lista') {
    const id = numero !== null ? sub.ids?.[numero - 1] : undefined;
    const o = id ? await prisma.orcamento.findFirst({ where: { id, empresaId: e.empresaId, numeroAutorizadoId: e.autorizado.id } }) : null;
    if (!o) {
      const lista = await ultimosEnviados(e);
      return { saidas: [`${TEXTO_INVALIDO}\n\n${textoLista(lista)}`], subestado: { etapa: 'meus_lista', ids: lista.map((x) => x.id) } };
    }
    return { saidas: [opcoesDoEnviado(o.nunota)], subestado: { etapa: 'meus_acao', orcamentoId: o.id } };
  }

  const o = sub.orcamentoId ? await prisma.orcamento.findFirst({ where: { id: sub.orcamentoId, empresaId: e.empresaId, numeroAutorizadoId: e.autorizado.id } }) : null;
  if (!o) return { saidas: [TEXTOS_ORCAMENTO.semOrcamentos], fim: 'proximo' };
  if (numero === 1) {
    const arquivoId = o.arquivoId ?? (await gerarPdfDoOrcamento(o.id, e.autorizado.nome).catch(() => null));
    if (!arquivoId) return { saidas: [TEXTOS_ORCAMENTO.semPdf], fim: 'proximo' };
    return { saidas: [{ documentoArquivoId: arquivoId, legenda: `Orçamento nº ${o.nunota} válido até ${ddmm(o.validoAte)}.` }], fim: 'proximo' };
  }
  if (numero === 2) {
    return { saidas: [`Vou chamar seu vendedor para fechar o pedido do orçamento nº ${o.nunota}.`], fim: { transferir: `Instalador quer fechar o orçamento nº ${o.nunota}` } };
  }
  if (numero === 3) return { saidas: [], fim: 'menu' };
  return { saidas: [`${TEXTO_INVALIDO}\n\n${opcoesDoEnviado(o.nunota)}`], subestado: sub };
}
