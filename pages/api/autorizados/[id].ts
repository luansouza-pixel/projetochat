import { auditar, empresaDa, ErroHttp, idDaRota, rota } from '../../../lib/api';
import { autorizadoPublico, camposAutorizado, novoCodigo } from '../../../lib/autorizados';
import { prisma } from '../../../lib/prisma';
import { configDaEmpresa, encerrarConversasDoNumero, lerDadosAutorizado } from '../../../lib/autorizadosApi';

async function carregar(empresaId: number, id: number) {
  const autorizado = await prisma.numeroAutorizado.findFirst({
    where: { id, empresaId },
    select: { id: true, telefone: true, telefoneChave: true, ativo: true },
  });
  if (!autorizado) throw new ErroHttp(404, 'Número não encontrado.');
  return autorizado;
}

export default rota({
  // Devolve { autorizado, codigo?, codigoExpiraEm? } — o código vem quando o telefone mudou e a empresa exige código
  PUT: {
    permissao: 'acesso.autorizados',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const atual = await carregar(empresaId, idDaRota(req));
      const dados = await lerDadosAutorizado(req, empresaId, true);
      const config = await configDaEmpresa(empresaId);
      const agora = new Date();

      // Telefone novo precisa provar de novo que é de quem foi cadastrado: perde a ativação e ganha um código
      const trocouTelefone = dados.telefoneChave !== undefined && dados.telefoneChave !== atual.telefoneChave;
      const codigoNovo = trocouTelefone && config.exigirCodigoAtivacao ? novoCodigo(atual.id, config.diasValidadeCodigo, agora) : null;

      const autorizado = await prisma.numeroAutorizado.update({
        where: { id: atual.id },
        data: { ...dados, ...(trocouTelefone ? { ativadoEm: null } : {}), ...(codigoNovo?.dados ?? {}) },
        select: camposAutorizado,
      });

      if (trocouTelefone) {
        await encerrarConversasDoNumero(empresaId, atual, 'Telefone do cadastro alterado: a conversa foi encerrada.');
      } else if (atual.ativo && dados.ativo === false) {
        await encerrarConversasDoNumero(empresaId, atual, 'Número desativado: a conversa foi encerrada e nada mais é enviado a ele.');
      }

      auditar(req, ctx, 'editar', 'numeroAutorizado', atual.id, { ...dados, telefoneChave: undefined });
      return {
        autorizado: autorizadoPublico(autorizado, agora, config.exigirCodigoAtivacao),
        ...(codigoNovo ? { codigo: codigoNovo.codigo, codigoExpiraEm: codigoNovo.codigoExpiraEm } : {}),
      };
    },
  },

  // POST ?acao=novo-codigo — gera um novo código de ativação (o anterior deixa de valer e as conversas abertas são encerradas)
  POST: {
    permissao: 'acesso.autorizados',
    executar: async (req, ctx) => {
      if (req.query.acao !== 'novo-codigo') throw new ErroHttp(400, 'Ação inválida.');
      const empresaId = empresaDa(ctx);
      const atual = await carregar(empresaId, idDaRota(req));
      const config = await configDaEmpresa(empresaId);
      const agora = new Date();

      const { codigo, codigoExpiraEm, dados } = novoCodigo(atual.id, config.diasValidadeCodigo, agora);
      const autorizado = await prisma.numeroAutorizado.update({ where: { id: atual.id }, data: dados, select: camposAutorizado });
      await encerrarConversasDoNumero(empresaId, atual, 'Novo código de ativação gerado: a conversa foi encerrada até o número ativar de novo.');
      auditar(req, ctx, 'novo-codigo', 'numeroAutorizado', atual.id);
      return { autorizado: autorizadoPublico(autorizado, agora, config.exigirCodigoAtivacao), codigo, codigoExpiraEm };
    },
  },
});
