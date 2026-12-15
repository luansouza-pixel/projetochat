import { randomBytes } from 'crypto';
import { auditar, empresaDa, ErroHttp, idDaRota, rota } from '../../../../lib/api';
import { credenciaisDoCanal } from '../../../../lib/canais';
import { cifrar } from '../../../../lib/cripto';
import { prisma } from '../../../../lib/prisma';
import { registrarWebhook360 } from '../../../../lib/whatsapp/provedor';

// POST — cadastra na 360dialog a URL do webhook deste canal, com o cabeçalho secreto que a rota
// pública confere. O segredo é gerado aqui, guardado cifrado e nunca aparece na tela.
export default rota({
  POST: {
    permissao: 'config.canais',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const canal = await prisma.canal.findFirst({ where: { id: idDaRota(req), empresaId } });
      if (!canal) throw new ErroHttp(404, 'Canal não encontrado.');
      if (canal.provedor !== 'DIALOG360') throw new ErroHttp(400, 'O registro automático do webhook é só para canais da 360dialog.');

      const base = (process.env.URL_PUBLICA || '').trim().replace(/\/+$/, '');
      if (!/^https:\/\/[^/\s]+/.test(base)) {
        throw new ErroHttp(400, 'Defina URL_PUBLICA no .env com o endereço HTTPS público do painel (ex.: https://painel.suaempresa.com.br).');
      }
      const cred = credenciaisDoCanal(canal.credenciais);
      if (!cred.apiKey) throw new ErroHttp(400, 'Cadastre a API Key da 360dialog neste canal antes.');

      let segredo = cred.segredoWebhook;
      if (!segredo) {
        segredo = randomBytes(24).toString('hex');
        // Guardado antes de registrar: se o registro falhar, a próxima tentativa usa o mesmo segredo
        await prisma.canal.update({
          where: { id: canal.id },
          data: { credenciais: { ...((canal.credenciais as Record<string, string>) || {}), segredoWebhook: cifrar(segredo) } },
        });
      }

      const url = `${base}/api/webhooks/whatsapp/${canal.webhookToken}`;
      try {
        await registrarWebhook360(cred.apiKey, url, segredo);
      } catch (erro) {
        throw new ErroHttp(502, (erro as Error).message);
      }
      auditar(req, ctx, 'registrar-webhook', 'canal', canal.id, { url });
      return { ok: true, url };
    },
  },
});
