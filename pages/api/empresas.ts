import { randomBytes } from 'crypto';
import { auditar, exigir, exigirSuperAdmin, rota, somenteDigitos, texto } from '../../lib/api';
import { prisma } from '../../lib/prisma';
import { PERFIS_PADRAO } from '../../lib/permissoes';

export default rota({
  // Super admin vê todas; demais usuários só a própria empresa.
  GET: {
    permissao: 'config.empresa',
    executar: async (_req, ctx) => {
      const where = ctx.usuario.superAdmin ? {} : { id: ctx.empresaId ?? -1 };
      return prisma.empresa.findMany({
        where,
        orderBy: { criadoEm: 'desc' },
        include: { _count: { select: { filiais: true, canais: true, usuarios: true } } },
      });
    },
  },

  // Cria empresa com filial matriz, perfis padrão e (opcional) o primeiro número.
  POST: {
    executar: async (req, ctx, res) => {
      exigirSuperAdmin(ctx);
      exigir(ctx, 'config.empresa');
      const nome = texto(req.body?.nome, { obrigatorio: true, max: 150, nome: 'Nome' });
      const cnpj = somenteDigitos(texto(req.body?.cnpj, { obrigatorio: true, max: 30, nome: 'CNPJ' }));
      const plano = texto(req.body?.plano, { max: 60 }) || 'FutureChat Pro';
      const numeroWpp = somenteDigitos(texto(req.body?.numeroWpp, { max: 30 }) || '');

      const empresa = await prisma.$transaction(async (tx) => {
        const nova = await tx.empresa.create({ data: { nome, cnpj, plano } });
        const matriz = await tx.filial.create({
          data: { empresaId: nova.id, nome: `${nome} - Matriz`, codigo: 'MATRIZ', matriz: true, cnpj },
        });
        await tx.perfil.createMany({
          data: PERFIS_PADRAO.map((p) => ({ ...p, empresaId: nova.id, padrao: true })),
        });
        if (numeroWpp) {
          await tx.canal.create({
            data: {
              empresaId: nova.id,
              filialId: matriz.id,
              nome: 'WhatsApp principal',
              numero: numeroWpp,
              webhookToken: randomBytes(24).toString('base64url'),
            },
          });
        }
        return nova;
      });

      auditar(req, ctx, 'criar', 'empresa', empresa.id, { nome, cnpj });
      res.status(201);
      return empresa;
    },
  },
});
