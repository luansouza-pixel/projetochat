import type { NextApiRequest } from 'next';
import { ErroHttp, inteiroOpcional, texto } from './api';
import { lerTipo } from './autorizados';
import { registrarEventoSistema } from './conversas';
import { garantirDaEmpresa } from './dados';
import { prisma } from './prisma';
import { chaveTelefone, normalizarTelefone } from './telefone';

// Helpers das rotas /api/autorizados/* e /api/config-bot (dependem do banco).

export async function configDaEmpresa(empresaId: number) {
  return (
    (await prisma.configBot.findUnique({ where: { empresaId } })) ?? {
      exigirCodigoAtivacao: true,
      diasValidadeCodigo: 7,
      departamentoPadraoId: null,
    }
  );
}

/**
 * Encerra as conversas abertas do número, com uma nota explicando o motivo.
 * O contato pode ter sido gravado com ou sem o nono dígito (como o WhatsApp entregou).
 */
export async function encerrarConversasDoNumero(empresaId: number, numero: { telefone: string; telefoneChave: string }, motivo: string) {
  const contatos = await prisma.contato.findMany({
    where: { empresaId, telefone: { in: [...new Set([numero.telefone, numero.telefoneChave])] } },
    select: { id: true },
  });
  if (!contatos.length) return;
  const abertas = await prisma.conversa.findMany({
    where: { empresaId, contatoId: { in: contatos.map((c) => c.id) }, status: { not: 'FINALIZADO' } },
    select: { id: true },
  });
  const agora = new Date();
  for (const { id } of abertas) {
    const { count } = await prisma.conversa.updateMany({
      where: { id, status: { not: 'FINALIZADO' } },
      data: { status: 'FINALIZADO', finalizadaEm: agora },
    });
    if (count) await registrarEventoSistema(id, motivo);
  }
}

/** Valida o corpo de criação/edição. Com `parcial`, campos ausentes ficam undefined. */
export async function lerDadosAutorizado(req: NextApiRequest, empresaId: number, parcial: boolean) {
  const b = req.body ?? {};
  const telefoneTexto = texto(b.telefone, { obrigatorio: !parcial, max: 30, nome: 'Telefone' });
  const telefone = telefoneTexto === undefined ? undefined : normalizarTelefone(telefoneTexto);
  if (telefone === null) throw new ErroHttp(400, 'Telefone inválido.');

  const tipo = b.tipo === undefined ? undefined : lerTipo(b.tipo);
  if (tipo === null) throw new ErroHttp(400, 'Tipo inválido.');

  const vendedorId = inteiroOpcional(b.vendedorId, 'Vendedor');
  if (vendedorId) {
    const existe = await prisma.usuario.count({ where: { id: vendedorId, empresaId } });
    if (!existe) throw new ErroHttp(400, 'Vendedor não pertence a esta empresa.');
  }
  const filialId = inteiroOpcional(b.filialId, 'Filial');
  await garantirDaEmpresa('filial', empresaId, [filialId]);

  return {
    nome: texto(b.nome, { obrigatorio: !parcial, max: 150, nome: 'Nome' }),
    telefone,
    telefoneChave: telefone ? chaveTelefone(telefone) : undefined,
    tipo,
    codParc: inteiroOpcional(b.codParc, 'Código do parceiro'),
    vendedorId,
    filialId,
    observacao: b.observacao === null ? null : texto(b.observacao, { max: 500, nome: 'Observação' }),
    ativo: typeof b.ativo === 'boolean' ? b.ativo : undefined,
    /** Pode usar o passo de orçamento enquanto a Integração ERP está em modo de teste */
    testador: typeof b.testador === 'boolean' ? b.testador : undefined,
    /** Assistente de IA ligado para o número (passo "assistente" do fluxo) */
    assistente: typeof b.assistente === 'boolean' ? b.assistente : undefined,
  };
}
