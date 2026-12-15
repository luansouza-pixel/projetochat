import type { Prisma } from '@prisma/client';
import { auditar, empresaDa, ErroHttp, idDaRota, rota, texto } from '../../../lib/api';
import { booleano } from '../../../lib/dados';
import { carregarFluxo, fluxoCompleto, lerRascunho, MSG_NAO_PUBLICADO, rascunhoDo } from '../../../lib/fluxo/api';
import { validarDefinicao } from '../../../lib/fluxo/validar';
import { lerConfig } from '../../../lib/erp/mapear';
import { prisma } from '../../../lib/prisma';

export default rota({
  GET: {
    permissao: 'config.fluxos',
    executar: async (req, ctx) => fluxoCompleto(await carregarFluxo(empresaDa(ctx), idDaRota(req))),
  },

  // { nome?, ativo?, rascunho? } — o rascunho só é validado por completo ao publicar
  PUT: {
    permissao: 'config.fluxos',
    executar: async (req, ctx) => {
      const atual = await carregarFluxo(empresaDa(ctx), idDaRota(req));
      const b = (req.body ?? {}) as Record<string, unknown>;
      const nome = b.nome === undefined ? undefined : texto(b.nome, { obrigatorio: true, max: 100, nome: 'Nome' });
      const ativo = booleano(b.ativo);
      if (b.ativo !== undefined && ativo === undefined) throw new ErroHttp(400, 'Campo ativo inválido.');
      const rascunho = b.rascunho === undefined ? undefined : lerRascunho(b.rascunho);

      const fluxo = await prisma.fluxo.update({ where: { id: atual.id }, data: { nome, ativo, rascunho } });
      // Sem o fluxo inteiro na auditoria: só o que mudou de nome/situação e se o rascunho foi salvo
      auditar(req, ctx, 'editar', 'fluxo', atual.id, { nome, ativo, rascunhoSalvo: rascunho !== undefined });
      return fluxoCompleto(fluxo);
    },
  },

  // POST ?acao=publicar — valida o rascunho e faz dele a versão que roda no WhatsApp.
  // Conversas no meio do fluxo recomeçam do início (a versão muda).
  POST: {
    permissao: 'config.fluxos',
    executar: async (req, ctx, res) => {
      if (req.query.acao !== 'publicar') throw new ErroHttp(400, 'Ação inválida.');
      const empresaId = empresaDa(ctx);
      const atual = await carregarFluxo(empresaId, idDaRota(req));
      const departamentos = await prisma.departamento.findMany({ where: { empresaId }, select: { id: true } });
      // Passo de consulta: a tabela de preço escolhida precisa existir na integração com o ERP
      const integracao = await prisma.integracaoErp.findUnique({ where: { empresaId }, select: { config: true } });
      const { definicao, problemas } = validarDefinicao(
        rascunhoDo(atual),
        departamentos.map((d) => d.id),
        integracao ? lerConfig(integracao.config).tabelas.map((t) => t.codigo) : undefined,
      );
      if (!definicao) {
        res.status(400);
        return { erro: MSG_NAO_PUBLICADO, problemas };
      }

      const fluxo = await prisma.fluxo.update({
        where: { id: atual.id },
        data: { definicao: definicao as unknown as Prisma.InputJsonObject, versao: { increment: 1 }, publicadoEm: new Date() },
      });
      auditar(req, ctx, 'publicar', 'fluxo', atual.id, { versao: fluxo.versao });
      return fluxoCompleto(fluxo);
    },
  },

  // Canais que usavam o fluxo ficam sem fluxo (SetNull): as conversas vão direto para a fila
  DELETE: {
    permissao: 'config.fluxos',
    executar: async (req, ctx) => {
      const atual = await carregarFluxo(empresaDa(ctx), idDaRota(req));
      await prisma.fluxo.delete({ where: { id: atual.id } });
      auditar(req, ctx, 'excluir', 'fluxo', atual.id, { nome: atual.nome });
      return { ok: true };
    },
  },
});
