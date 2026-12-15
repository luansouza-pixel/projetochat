import { auditar, empresaDa, ErroHttp, idDaRota, rota } from '../../../lib/api';
import { dadosFilial } from '../../../lib/dados';
import { prisma } from '../../../lib/prisma';

export default rota({
  PUT: {
    permissao: 'config.empresa',
    executar: async (req, ctx) => {
      const id = idDaRota(req);
      const atual = await prisma.filial.findFirstOrThrow({ where: { id, empresaId: empresaDa(ctx) } });
      const dados = dadosFilial(req.body, false);
      if (atual.matriz && dados.ativa === false) throw new ErroHttp(400, 'A matriz não pode ser desativada.');
      const filial = await prisma.filial.update({ where: { id }, data: dados });
      auditar(req, ctx, 'editar', 'filial', id, dados);
      return filial;
    },
  },
});
