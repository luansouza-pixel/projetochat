import { auditar, empresaDa, idDaRota, inteiroOpcional, rota, somenteDigitos, texto } from '../../../lib/api';
import { camposCanal, canalPublico, lerProvedor, mesclarCredenciais } from '../../../lib/canais';
import { booleano, garantirDaEmpresa } from '../../../lib/dados';
import { prisma } from '../../../lib/prisma';
import { desconectar } from '../../../lib/whatsapp/qrcode/sessao';

export default rota({
  PUT: {
    permissao: 'config.canais',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const id = idDaRota(req);
      const atual = await prisma.canal.findFirstOrThrow({ where: { id, empresaId } });

      const filialId = inteiroOpcional(req.body?.filialId, 'Filial');
      const fluxoId = inteiroOpcional(req.body?.fluxoId, 'Fluxo');
      await garantirDaEmpresa('filial', empresaId, [filialId]);
      await garantirDaEmpresa('fluxo', empresaId, [fluxoId]);
      const numero = texto(req.body?.numero, { max: 30, nome: 'Número' });
      const provedor = lerProvedor(req.body?.provedor);
      const ativo = booleano(req.body?.ativo);
      const dados = {
        nome: texto(req.body?.nome, { max: 100, nome: 'Nome' }),
        numero: numero ? somenteDigitos(numero) : undefined,
        provedor,
        filialId,
        fluxoId,
        ativo,
        credenciais: req.body?.credenciais ? mesclarCredenciais(atual.credenciais, req.body.credenciais) : undefined,
      };

      // Canal QR Code que deixa de ser QR Code ou é desativado: sai do WhatsApp comum antes de gravar.
      // Senão o socket aberto continuaria trazendo as mensagens do celular de testes.
      const mudouProvedor = provedor !== undefined && provedor !== atual.provedor;
      if (atual.provedor === 'WHATSAPP_QRCODE' && (mudouProvedor || ativo === false)) await desconectar(id);

      const canal = await prisma.canal.update({
        where: { id },
        // provedor novo começa como um canal recém-cadastrado
        data: { ...dados, ...(mudouProvedor ? { status: 'PENDENTE' as const } : {}) },
        select: camposCanal,
      });
      // não registra as credenciais na auditoria
      auditar(req, ctx, 'editar', 'canal', id, { nome: canal.nome, numero: canal.numero, ativo: canal.ativo });
      return canalPublico(canal);
    },
  },
});
