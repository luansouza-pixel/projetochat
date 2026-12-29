import { auditar, empresaDa, rota, texto } from '../../../lib/api';
import { autorizadoPublico, camposAutorizado, novoCodigo } from '../../../lib/autorizados';
import { configDaEmpresa, lerDadosAutorizado } from '../../../lib/autorizadosApi';
import { prisma } from '../../../lib/prisma';

export default rota({
  GET: {
    permissao: 'acesso.autorizados',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const busca = texto(req.query.busca, { max: 100, nome: 'Busca' });
      const digitos = busca?.replace(/\D/g, '');
      const [lista, config] = await Promise.all([
        prisma.numeroAutorizado.findMany({
          where: {
            empresaId,
            ...(busca
              ? { OR: [{ nome: { contains: busca, mode: 'insensitive' as const } }, ...(digitos ? [{ telefone: { contains: digitos } }] : [])] }
              : {}),
          },
          select: camposAutorizado,
          orderBy: { nome: 'asc' },
          take: 500,
        }),
        configDaEmpresa(empresaId),
      ]);
      const agora = new Date();
      return lista.map((a) => autorizadoPublico(a, agora, config.exigirCodigoAtivacao));
    },
  },

  POST: {
    permissao: 'acesso.autorizados',
    executar: async (req, ctx, res) => {
      const empresaId = empresaDa(ctx);
      const dados = await lerDadosAutorizado(req, empresaId, false);
      const config = await configDaEmpresa(empresaId);
      const agora = new Date();

      const criado = await prisma.numeroAutorizado.create({
        data: {
          empresaId,
          nome: dados.nome!,
          telefone: dados.telefone!,
          telefoneChave: dados.telefoneChave!,
          tipo: dados.tipo ?? 'INSTALADOR',
          codParc: dados.codParc ?? null,
          vendedorId: dados.vendedorId ?? null,
          filialId: dados.filialId ?? null,
          observacao: dados.observacao ?? null,
          endereco: dados.endereco ?? null,
          logoArquivoId: dados.logoArquivoId ?? null,
          testador: dados.testador ?? false,
          assistente: dados.assistente ?? false,
        },
      });
      const { codigo, codigoExpiraEm, dados: dadosCodigo } = novoCodigo(criado.id, config.diasValidadeCodigo, agora);
      const autorizado = await prisma.numeroAutorizado.update({ where: { id: criado.id }, data: dadosCodigo, select: camposAutorizado });

      // O código nunca vai para a auditoria
      auditar(req, ctx, 'criar', 'numeroAutorizado', criado.id, { telefone: criado.telefone, nome: criado.nome });
      res.status(201);
      return { autorizado: autorizadoPublico(autorizado, agora, config.exigirCodigoAtivacao), codigo, codigoExpiraEm };
    },
  },
});
