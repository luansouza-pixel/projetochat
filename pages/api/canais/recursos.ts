import { rota } from '../../../lib/api';
import { qrcodeHabilitado } from '../../../lib/whatsapp/qrcode/habilitado';

// GET — recursos de canal disponíveis neste servidor (a tela de canais mostra só o que está ligado)
export default rota({
  GET: {
    permissao: 'config.canais',
    executar: async () => ({ qrcode: qrcodeHabilitado() }),
  },
});
