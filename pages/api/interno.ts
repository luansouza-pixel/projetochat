import type { Prisma } from '@prisma/client';
import { empresaDa, ErroHttp, inteiroOpcional, rota, texto } from '../../lib/api';
import { arquivoParaEnviar } from '../../lib/arquivos/envio';
import { detectarCategoriaPorMime } from '../../lib/arquivos/tipo';
import { validarLocalizacao } from '../../lib/localizacaoApi';
import { prisma } from '../../lib/prisma';
import { MARCADORES_MIDIA, textoDaSaida, type Localizacao } from '../../lib/whatsapp/tipos';

// Chat interno entre usuários da mesma empresa: texto, arquivo (com legenda) ou localização.

const campos = {
  id: true,
  tipo: true,
  texto: true,
  remetenteId: true,
  criadoEm: true,
  conteudo: true,
  remetente: { select: { nome: true } },
  arquivo: { select: { id: true, nome: true, mime: true, tamanho: true } },
} as const;

type InternaBanco = Prisma.MensagemInternaGetPayload<{ select: typeof campos }>;

function paraTela({ conteudo, ...m }: InternaBanco) {
  const c = conteudo as { tipo?: string; localizacao?: Localizacao } | null;
  return { ...m, localizacao: c?.tipo === 'localizacao' && c.localizacao ? c.localizacao : null };
}

export default rota({
  // GET ?com=<usuarioId>  -> conversa com esse usuário (e marca como lida)
  // GET                   -> não lidas por remetente
  GET: {
    permissao: 'interno.usar',
    executar: async (req, ctx) => {
      const empresaId = empresaDa(ctx);
      const eu = ctx.usuario.id;
      const com = inteiroOpcional(req.query.com, 'Usuário');

      if (!com) {
        const naoLidas = await prisma.mensagemInterna.groupBy({
          by: ['remetenteId'],
          where: { empresaId, destinatarioId: eu, lida: false },
          _count: { _all: true },
        });
        return Object.fromEntries(naoLidas.map((n) => [n.remetenteId, n._count._all]));
      }

      const filtro = {
        empresaId,
        OR: [
          { remetenteId: eu, destinatarioId: com },
          { remetenteId: com, destinatarioId: eu },
        ],
      };
      const [mensagens] = await Promise.all([
        prisma.mensagemInterna.findMany({ where: filtro, orderBy: { id: 'desc' }, take: 200, select: campos }),
        prisma.mensagemInterna.updateMany({ where: { empresaId, remetenteId: com, destinatarioId: eu, lida: false }, data: { lida: true } }),
      ]);
      return mensagens.reverse().map(paraTela);
    },
  },

  // { destinatarioId, texto } | { destinatarioId, arquivoId, texto? (legenda) } | { destinatarioId, localizacao }
  POST: {
    permissao: 'interno.usar',
    executar: async (req, ctx, res) => {
      const empresaId = empresaDa(ctx);
      const corpo = req.body ?? {};
      const destinatarioId = inteiroOpcional(corpo.destinatarioId, 'Destinatário');
      if (!destinatarioId || destinatarioId === ctx.usuario.id) throw new ErroHttp(400, 'Destinatário inválido.');
      const destino = await prisma.usuario.findFirst({ where: { id: destinatarioId, empresaId, ativo: true } });
      if (!destino) throw new ErroHttp(400, 'Destinatário inválido.');

      const temArquivo = corpo.arquivoId !== undefined && corpo.arquivoId !== null;
      const temLocal = corpo.localizacao !== undefined && corpo.localizacao !== null;
      if (temArquivo && temLocal) throw new ErroHttp(400, 'Envie um arquivo ou uma localização, não os dois.');
      if (temLocal && typeof corpo.texto === 'string' && corpo.texto.trim()) throw new ErroHttp(400, 'Localização não leva texto.');

      let dados: Prisma.MensagemInternaUncheckedCreateInput;
      const base = { empresaId, remetenteId: ctx.usuario.id, destinatarioId };
      if (temArquivo) {
        const arquivo = await arquivoParaEnviar(ctx, corpo.arquivoId);
        const categoria = detectarCategoriaPorMime(arquivo.mime);
        const legenda = texto(corpo.texto, { max: 1024, nome: 'Legenda' });
        dados = { ...base, tipo: categoria, texto: legenda || MARCADORES_MIDIA[categoria], arquivoId: arquivo.id };
      } else if (temLocal) {
        const localizacao = validarLocalizacao(corpo.localizacao);
        dados = { ...base, tipo: 'localizacao', texto: textoDaSaida({ tipo: 'localizacao', localizacao }), conteudo: { tipo: 'localizacao', localizacao } };
      } else {
        dados = { ...base, tipo: 'texto', texto: texto(corpo.texto, { obrigatorio: true, max: 4000, nome: 'Mensagem' }) };
      }

      const mensagem = await prisma.mensagemInterna.create({ data: dados, select: campos });
      res.status(201);
      return paraTela(mensagem);
    },
  },
});
