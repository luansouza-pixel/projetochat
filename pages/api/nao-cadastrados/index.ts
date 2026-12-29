import { auditar, empresaDa, ErroHttp, inteiroOpcional, rota, texto } from '../../../lib/api';
import { lerDadosAutorizado } from '../../../lib/autorizadosApi';
import { prisma } from '../../../lib/prisma';
import { chaveTelefone } from '../../../lib/telefone';
import { esquecerNaoCadastrado, ignorarNaoCadastrado, listarNaoCadastrados, verNaoCadastrado } from '../../../lib/whatsapp/naoCadastrados';
import { provedorDoCanal } from '../../../lib/whatsapp/provedor';
import { receberGuardadas } from '../../../lib/whatsapp/receber';

// Quem escreveu para o canal QR Code sem cadastro (só em memória: lib/whatsapp/naoCadastrados.ts).
// GET — nome, telefone e quantidade; POST { acao: 'cadastrar' | 'ignorar', canalId, telefone, nome?, filialId?, assistente? }

export default rota({
  GET: {
    permissao: 'acesso.autorizados',
    executar: async (_req, ctx) => {
      const empresaId = empresaDa(ctx);
      const lista = listarNaoCadastrados(empresaId, new Date());
      if (!lista.length) return [];
      // Cadastrados nesse meio-tempo por Números autorizados
      const cadastrados = await prisma.numeroAutorizado.findMany({
        where: { empresaId, telefoneChave: { in: lista.map((n) => chaveTelefone(n.telefone)) } },
        select: { telefoneChave: true },
      });
      const chaves = new Set(cadastrados.map((c) => c.telefoneChave));
      return lista.filter((n) => !chaves.has(chaveTelefone(n.telefone)));
    },
  },
  POST: {
    permissao: 'acesso.autorizados',
    executar: async (req, ctx, res) => {
      const empresaId = empresaDa(ctx);
      const canalId = inteiroOpcional(req.body?.canalId, 'Canal');
      const telefone = texto(req.body?.telefone, { obrigatorio: true, max: 30, nome: 'Telefone' });
      const espera = canalId ? verNaoCadastrado(empresaId, canalId, telefone, new Date()) : null;
      if (!canalId || !espera) throw new ErroHttp(404, 'Este contato não está mais na espera. Peça para ele escrever de novo.');

      if (req.body?.acao === 'ignorar') {
        ignorarNaoCadastrado(canalId, telefone);
        return { ok: true };
      }
      if (req.body?.acao !== 'cadastrar') throw new ErroHttp(400, 'Ação inválida.');

      const dados = await lerDadosAutorizado(req, empresaId, false);
      const canal = await prisma.canal.findFirstOrThrow({ where: { id: canalId, empresaId } });
      // Quem cadastra viu a pessoa escrevendo deste número: não precisa do código de ativação
      const numero = await prisma.numeroAutorizado.create({
        data: {
          empresaId,
          nome: dados.nome!,
          telefone: espera.telefone,
          telefoneChave: chaveTelefone(espera.telefone),
          filialId: dados.filialId ?? null,
          assistente: dados.assistente ?? false,
          ativadoEm: new Date(),
        },
      });
      auditar(req, ctx, 'criar', 'numeroAutorizado', numero.id, { telefone: numero.telefone, nome: numero.nome, origem: 'lista de conversas' });

      esquecerNaoCadastrado(canalId, telefone);
      await receberGuardadas(canal, espera.mensagens, new Date(), provedorDoCanal(canal));
      const conversa = await prisma.conversa.findFirst({
        where: { empresaId, canalId, contato: { telefone: espera.telefone } },
        orderBy: { id: 'desc' },
        select: { id: true, status: true },
      });
      res.status(201);
      return { conversaId: conversa?.id ?? null, status: conversa?.status ?? null };
    },
  },
});
