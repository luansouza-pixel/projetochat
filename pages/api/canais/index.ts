import { randomBytes } from 'crypto';
import { auditar, empresaDa, inteiroOpcional, rota, somenteDigitos, texto } from '../../../lib/api';
import { camposCanal, canalPublico, lerProvedor, mesclarCredenciais } from '../../../lib/canais';
import { garantirDaEmpresa } from '../../../lib/dados';
import { prisma } from '../../../lib/prisma';

export default rota({
  GET: {
    permissao: 'config.canais',
    executar: async (_req, ctx) => {
      const canais = await prisma.canal.findMany({
        where: { empresaId: empresaDa(ctx) },
        select: camposCanal,
        orderBy: { criadoEm: 'asc' },
      });
      return canais.map(canalPublico);
    },
  },
  POST: {
    permissao: 'config.canais',
    executar: async (req, ctx, res) => {
      const empresaId = empresaDa(ctx);
      const filialId = inteiroOpcional(req.body?.filialId, 'Filial');
      const fluxoId = inteiroOpcional(req.body?.fluxoId, 'Fluxo');
      await garantirDaEmpresa('filial', empresaId, [filialId]);
      await garantirDaEmpresa('fluxo', empresaId, [fluxoId]);

      const canal = await prisma.canal.create({
        data: {
          empresaId,
          filialId: filialId ?? null,
          fluxoId: fluxoId ?? null,
          nome: texto(req.body?.nome, { obrigatorio: true, max: 100, nome: 'Nome' }),
          numero: somenteDigitos(texto(req.body?.numero, { obrigatorio: true, max: 30, nome: 'Número' })),
          provedor: lerProvedor(req.body?.provedor) ?? 'DIALOG360',
          credenciais: mesclarCredenciais({}, req.body?.credenciais),
          webhookToken: randomBytes(24).toString('base64url'),
        },
        select: camposCanal,
      });
      auditar(req, ctx, 'criar', 'canal', canal.id, { numero: canal.numero });
      res.status(201);
      return canalPublico(canal);
    },
  },
});
