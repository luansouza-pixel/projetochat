import type { TipoAutorizado } from '@prisma/client';
import { gerarCodigo, hashCodigo } from './acesso/codigo';
import { MAX_TENTATIVAS_CODIGO } from './acesso/decidir';
import { chaveTelefone, normalizarTelefone } from './telefone';

// Regras do cadastro de números autorizados (usadas pelas rotas /api/autorizados/*).

export type Situacao = 'ATIVO' | 'AGUARDANDO_CODIGO' | 'CODIGO_EXPIRADO' | 'BLOQUEADO' | 'INATIVO';

export function situacaoDo(
  a: { ativo: boolean; ativadoEm: Date | null; codigoHash: string | null; codigoExpiraEm: Date | null; tentativasCodigo: number },
  agora: Date,
  exigirCodigo: boolean,
): Situacao {
  if (!a.ativo) return 'INATIVO';
  if (a.ativadoEm || !exigirCodigo) return 'ATIVO';
  if (a.tentativasCodigo >= MAX_TENTATIVAS_CODIGO) return 'BLOQUEADO';
  if (!a.codigoHash || !a.codigoExpiraEm || a.codigoExpiraEm <= agora) return 'CODIGO_EXPIRADO';
  return 'AGUARDANDO_CODIGO';
}

/** Gera um código novo para o número: devolve o código (mostrar uma vez) e os campos a gravar. */
export function novoCodigo(numeroAutorizadoId: number, diasValidade: number, agora: Date) {
  const codigo = gerarCodigo();
  const codigoExpiraEm = new Date(agora.getTime() + diasValidade * 86400000);
  return {
    codigo,
    codigoExpiraEm,
    dados: { codigoHash: hashCodigo(codigo, numeroAutorizadoId), codigoExpiraEm, tentativasCodigo: 0, ativadoEm: null },
  };
}

export function lerTipo(valor: unknown): TipoAutorizado | null {
  if (valor === undefined || valor === null || valor === '') return 'INSTALADOR';
  const t = String(valor).trim().toUpperCase();
  return t === 'INSTALADOR' || t === 'CLIENTE' ? t : null;
}

/** Campos devolvidos ao painel — nunca o hash do código */
export const camposAutorizado = {
  id: true,
  nome: true,
  telefone: true,
  tipo: true,
  codParc: true,
  testador: true,
  assistente: true,
  ativo: true,
  ativadoEm: true,
  observacao: true,
  endereco: true,
  logoArquivoId: true,
  codigoHash: true,
  codigoExpiraEm: true,
  tentativasCodigo: true,
  criadoEm: true,
  vendedor: { select: { id: true, nome: true } },
  filial: { select: { id: true, nome: true } },
} as const;

type AutorizadoBanco = {
  codigoHash: string | null;
  codigoExpiraEm: Date | null;
  tentativasCodigo: number;
  ativo: boolean;
  ativadoEm: Date | null;
};

export function autorizadoPublico<T extends AutorizadoBanco>(a: T, agora: Date, exigirCodigo: boolean) {
  const situacao = situacaoDo(a, agora, exigirCodigo);
  const publico: Partial<T> = { ...a };
  delete publico.codigoHash;
  delete publico.tentativasCodigo;
  return { ...(publico as Omit<T, 'codigoHash' | 'tentativasCodigo'>), situacao };
}

export type LinhaCsv = {
  linha: number;
  telefone: string;
  nome: string;
  tipo: TipoAutorizado;
  codParc: number | null;
  emailVendedor: string | null;
  codigoFilial: string | null;
};

type ErroLinha = { linha: number; motivo: string };

const limpar = (v: string | undefined) => (v ?? '').trim().replace(/^"(.*)"$/, '$1').trim();

/** Lê a planilha de importação. Colunas: telefone, nome, tipo, codparc, email_vendedor, codigo_filial. */
export function lerCsvAutorizados(csv: string): { linhas: LinhaCsv[]; erros: ErroLinha[] } {
  const brutas = csv.replace(/^﻿/, '').split(/\r?\n/);
  const cabecalho = brutas[0] ?? '';
  const separador = cabecalho.includes(';') ? ';' : ',';
  const colunas = cabecalho.split(separador).map((c) => limpar(c).toLowerCase());
  const indice = (nome: string) => colunas.indexOf(nome);

  if (indice('telefone') < 0 || indice('nome') < 0) {
    return { linhas: [], erros: [{ linha: 1, motivo: 'O cabeçalho precisa ter as colunas telefone e nome.' }] };
  }

  const linhas: LinhaCsv[] = [];
  const erros: ErroLinha[] = [];
  const vistos = new Map<string, number>();

  brutas.slice(1).forEach((bruta, i) => {
    const linha = i + 2;
    if (!bruta.trim()) return;
    const celulas = bruta.split(separador);
    const valor = (nome: string) => (indice(nome) >= 0 ? limpar(celulas[indice(nome)]) : '');

    const telefone = normalizarTelefone(valor('telefone'));
    if (!telefone) return void erros.push({ linha, motivo: 'Telefone inválido.' });
    const nome = valor('nome');
    if (!nome) return void erros.push({ linha, motivo: 'Nome é obrigatório.' });
    const tipo = lerTipo(valor('tipo'));
    if (!tipo) return void erros.push({ linha, motivo: 'Tipo inválido.' });
    const codParcTexto = valor('codparc');
    const codParc = codParcTexto ? Number(codParcTexto) : null;
    if (codParc !== null && (!Number.isInteger(codParc) || codParc <= 0)) {
      return void erros.push({ linha, motivo: 'Código do parceiro inválido.' });
    }
    const chave = chaveTelefone(telefone);
    const anterior = vistos.get(chave);
    if (anterior) return void erros.push({ linha, motivo: `Telefone repetido no arquivo (linha ${anterior}).` });
    vistos.set(chave, linha);

    linhas.push({
      linha,
      telefone,
      nome: nome.slice(0, 150),
      tipo,
      codParc,
      emailVendedor: valor('email_vendedor').toLowerCase() || null,
      codigoFilial: valor('codigo_filial') || null,
    });
  });

  return { linhas, erros };
}
