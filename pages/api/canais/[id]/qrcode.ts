import QRCode from 'qrcode';
import { auditar, empresaDa, ErroHttp, idDaRota, rota } from '../../../../lib/api';
import { prisma } from '../../../../lib/prisma';
import { chaveTelefone } from '../../../../lib/telefone';
import { MSG_QRCODE_DESLIGADO, qrcodeHabilitado } from '../../../../lib/whatsapp/qrcode/habilitado';
import { conectar, desconectar, estadoConexao } from '../../../../lib/whatsapp/qrcode/sessao';

// Conexão do WhatsApp comum por QR Code (só testes).
// GET — estado atual (QR como imagem, número conectado); POST ?acao=conectar|desconectar

async function carregarCanal(empresaId: number, id: number) {
  if (!qrcodeHabilitado()) throw new ErroHttp(400, MSG_QRCODE_DESLIGADO);
  const canal = await prisma.canal.findFirst({ where: { id, empresaId }, select: { id: true, numero: true, provedor: true } });
  if (!canal) throw new ErroHttp(404, 'Canal não encontrado.');
  if (canal.provedor !== 'WHATSAPP_QRCODE') throw new ErroHttp(400, 'Este canal não usa QR Code.');
  return canal;
}

async function resposta(canal: { id: number; numero: string }) {
  const estado = estadoConexao(canal.id);
  return {
    status: estado.status,
    qr: estado.status === 'AGUARDANDO_QR' && estado.qr ? await QRCode.toDataURL(estado.qr, { margin: 1, width: 280 }) : null,
    numero: estado.numero ?? null,
    numeroCadastrado: canal.numero,
    divergente: Boolean(estado.numero) && chaveTelefone(estado.numero!) !== chaveTelefone(canal.numero),
    erro: estado.erro ?? null,
  };
}

export default rota({
  GET: {
    permissao: 'config.canais',
    executar: async (req, ctx) => resposta(await carregarCanal(empresaDa(ctx), idDaRota(req))),
  },
  POST: {
    permissao: 'config.canais',
    executar: async (req, ctx) => {
      const canal = await carregarCanal(empresaDa(ctx), idDaRota(req));
      if (req.query.acao === 'conectar') {
        await conectar(canal.id);
        auditar(req, ctx, 'conectar-qrcode', 'canal', canal.id);
      } else if (req.query.acao === 'desconectar') {
        await desconectar(canal.id);
        auditar(req, ctx, 'desconectar-qrcode', 'canal', canal.id);
      } else {
        throw new ErroHttp(400, 'Ação inválida.');
      }
      return resposta(canal);
    },
  },
});
