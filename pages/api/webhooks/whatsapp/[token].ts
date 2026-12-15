import type { NextApiRequest, NextApiResponse } from 'next';
import { credenciaisDoCanal } from '../../../../lib/canais';
import { iguaisSeguro } from '../../../../lib/cripto';
import { prisma } from '../../../../lib/prisma';
import { CABECALHO_SEGREDO, provedorDoCanal, type ProvedorWhatsApp } from '../../../../lib/whatsapp/provedor';
import { aplicarStatus, receberMensagem } from '../../../../lib/whatsapp/receber';
import { lerWebhook } from '../../../../lib/whatsapp/webhook';

// Webhook público da 360dialog. Única rota sem sessão: o canal é identificado pelo token aleatório
// da URL (Canal.webhookToken) e a origem é conferida pelo cabeçalho secreto que a 360dialog manda
// em todo POST. URL e cabeçalho são cadastrados na 360dialog pelo botão "Registrar na 360dialog"
// (Configurações → Canais → Webhook), que gera o segredo e o guarda cifrado.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  const token = typeof req.query.token === 'string' ? req.query.token : '';
  let canal;
  let segredo: string | undefined;
  try {
    canal = token ? await prisma.canal.findFirst({ where: { webhookToken: token, ativo: true } }) : null;
    if (canal) segredo = credenciaisDoCanal(canal.credenciais).segredoWebhook;
  } catch (erro) {
    // Banco fora do ar (ou CHAVE_MESTRA errada): 500 faz o provedor reenviar depois
    console.error('[webhook] falha ao buscar canal', erro);
    return res.status(500).json({ erro: 'Indisponível' });
  }
  if (!canal) return res.status(404).json({ erro: 'Canal não encontrado' });

  const recebido = req.headers[CABECALHO_SEGREDO.toLowerCase()];
  if (!segredo || typeof recebido !== 'string' || !iguaisSeguro(recebido, segredo)) {
    return res.status(401).json({ erro: 'Não autorizado' });
  }

  const { mensagens, status } = lerWebhook(req.body);

  // O provedor só é criado quando realmente for usado (recusa direta a número não autorizado)
  const provedor: ProvedorWhatsApp = {
    enviar: (para, conteudo, anexo) => provedorDoCanal(canal).enviar(para, conteudo, anexo),
    baixarMidia: (midia) => provedorDoCanal(canal).baixarMidia(midia),
  };

  for (const st of status) {
    await aplicarStatus(st).catch((erro) => console.error('[webhook] falha ao aplicar status', erro));
  }
  for (const msg of mensagens) {
    await receberMensagem(canal, msg, new Date(), provedor).catch((erro) => console.error('[webhook] falha ao receber mensagem', erro));
  }

  return res.status(200).json({ ok: true });
}
