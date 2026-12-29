import type { ProvedorCanal, StatusCanal } from '@prisma/client';
import { randomBytes } from 'crypto';
import { auditar, empresaDa, inteiroOpcional, rota, somenteDigitos, texto } from '../../../lib/api';
import { camposCanal, canalPublico, lerProvedor, mesclarCredenciais } from '../../../lib/canais';
import { garantirDaEmpresa } from '../../../lib/dados';
import { prisma } from '../../../lib/prisma';
import { estadoConexao } from '../../../lib/whatsapp/qrcode/sessao';

/** QR Code: a conexão vive neste processo, e o status gravado pode ter ficado para trás (queda, reinício) */
function statusReal(canal: { id: number; provedor: ProvedorCanal; status: StatusCanal }): StatusCanal {
  if (canal.provedor !== 'WHATSAPP_QRCODE') return canal.status;
  const { status } = estadoConexao(canal.id);
  return status === 'AGUARDANDO_QR' || status === 'CONECTANDO' ? 'PENDENTE' : status;
}

export default rota({
  GET: {
    permissao: 'config.canais',
    executar: async (_req, ctx) => {
      const canais = await prisma.canal.findMany({
        where: { empresaId: empresaDa(ctx) },
        select: camposCanal,
        orderBy: { criadoEm: 'asc' },
      });
      return canais.map((c) => ({ ...canalPublico(c), status: statusReal(c) }));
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
