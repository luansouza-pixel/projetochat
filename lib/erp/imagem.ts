import { detectarTipo } from '../arquivos/tipo';
import { prisma } from '../prisma';
import { decifrarCredenciais } from './consultar';
import { lerConfig } from './mapear';
import { baixarImagemSankhya } from './sankhya';

// Foto do cadastro do produto no Sankhya. Guardada na memória do painel por algumas horas (inclusive "não tem foto"),
// para a mesma lista não baixar tudo de novo. Falha do ERP não é guardada e nunca impede a tela ou o PDF.

export type ImagemProduto = { dados: Buffer; mime: string };
type Guardada = { quando: number; imagem: ImagemProduto | null };

const VALIDADE_MS = 6 * 3600_000;
const MAX_GUARDADAS = 400;
const MAX_JUNTAS = 6;

type Memoria = { fotos: Map<string, Guardada>; andamento: Map<string, Promise<ImagemProduto | null>>; ativas: number; espera: (() => void)[] };
const m: Memoria = ((globalThis as unknown as { __imagensErp?: Memoria }).__imagensErp ??= { fotos: new Map(), andamento: new Map(), ativas: 0, espera: [] });

/** No máximo MAX_JUNTAS downloads ao mesmo tempo, para não pesar no ERP */
async function comVaga<T>(f: () => Promise<T>): Promise<T> {
  if (m.ativas >= MAX_JUNTAS) await new Promise<void>((liberar) => m.espera.push(liberar));
  else m.ativas++;
  try {
    return await f();
  } finally {
    const proxima = m.espera.shift();
    if (proxima) proxima();
    else m.ativas--;
  }
}

export const codigoDeFoto = (codigo: string) => /^\d{1,10}$/.test(codigo);

/** null = produto sem foto. Lança se o ERP não respondeu. */
export async function imagemDoProduto(empresaId: number, codigo: string): Promise<ImagemProduto | null> {
  if (!codigoDeFoto(codigo)) return null;
  const chave = `${empresaId}:${codigo}`;
  const guardada = m.fotos.get(chave);
  if (guardada && Date.now() - guardada.quando < VALIDADE_MS) return guardada.imagem;
  const emAndamento = m.andamento.get(chave);
  if (emAndamento) return emAndamento;

  const baixar = comVaga(async () => {
    const integracao = await prisma.integracaoErp.findUnique({ where: { empresaId } });
    if (!integracao?.ativo || integracao.tipo !== 'SANKHYA') return null;
    const dados = await baixarImagemSankhya(empresaId, lerConfig(integracao.config), decifrarCredenciais(integracao.credenciais), codigo);
    // O tipo vem do conteúdo: nada que não seja imagem de verdade chega ao navegador ou ao PDF
    const tipo = dados && detectarTipo(dados, '');
    const imagem = dados && tipo?.categoria === 'imagem' ? { dados, mime: tipo.mime } : null;
    m.fotos.delete(chave);
    m.fotos.set(chave, { quando: Date.now(), imagem });
    if (m.fotos.size > MAX_GUARDADAS) m.fotos.delete(m.fotos.keys().next().value!);
    return imagem;
  }).finally(() => m.andamento.delete(chave));
  m.andamento.set(chave, baixar);
  return baixar;
}

/** Testes */
export function esquecerImagens() {
  m.fotos.clear();
}
