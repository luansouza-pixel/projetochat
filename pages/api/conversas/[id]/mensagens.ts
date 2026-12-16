import type { Prisma } from '@prisma/client';
import { ErroHttp, idDaRota, inteiroOpcional, rota, texto } from '../../../../lib/api';
import { arquivoParaEnviar } from '../../../../lib/arquivos/envio';
import { tipoWhatsApp } from '../../../../lib/arquivos/tipo';
import { carregarConversa, exigirDonoOuGestor } from '../../../../lib/conversas';
import { validarLocalizacao } from '../../../../lib/localizacaoApi';
import { prisma } from '../../../../lib/prisma';
import { enfileirar, motivoParaNaoEnviar } from '../../../../lib/whatsapp/fila';
import type { ConteudoSaida, Localizacao } from '../../../../lib/whatsapp/tipos';

const camposMensagem = {
  id: true,
  direcao: true,
  origem: true,
  tipo: true,
  texto: true,
  midiaUrl: true,
  interna: true,
  status: true,
  erro: true,
  criadoEm: true,
  conteudo: true,
  autor: { select: { id: true, nome: true } },
  arquivo: { select: { id: true, nome: true, mime: true, tamanho: true } },
} as const;

type MensagemBanco = Prisma.MensagemGetPayload<{ select: typeof camposMensagem }>;

/** Formato da tela: o conteúdo cru (dados do provedor) não sai; só a localização, quando houver */
function paraTela({ conteudo, ...m }: MensagemBanco) {
  const c = conteudo as { tipo?: string; localizacao?: Localizacao } | null;
  return { ...m, localizacao: c?.tipo === 'localizacao' && c.localizacao ? c.localizacao : null };
}

/** "12,15,18" → [12, 15, 18] (no máximo 50; ignora o que não for id) */
function lerIds(valor: unknown): number[] {
  if (typeof valor !== 'string' || !valor) return [];
  return valor
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 50);
}

export default rota({
  // GET ?depois=<id>&acompanhar=<ids> — polling do chat: traz as novas e o estado atual das
  // mensagens enviadas que ainda podem mudar de status (pendente → enviada → entregue → lida/erro)
  GET: {
    permissao: 'atendimento.ver',
    executar: async (req, ctx) => {
      const conversa = await carregarConversa(ctx, idDaRota(req));
      const depois = inteiroOpcional(req.query.depois, 'depois');
      if (depois) {
        const acompanhar = lerIds(req.query.acompanhar);
        const novas = await prisma.mensagem.findMany({
          where: { conversaId: conversa.id, OR: [{ id: { gt: depois } }, ...(acompanhar.length ? [{ id: { in: acompanhar } }] : [])] },
          select: camposMensagem,
          orderBy: { id: 'asc' },
        });
        return novas.map(paraTela);
      }
      const ultimas = await prisma.mensagem.findMany({
        where: { conversaId: conversa.id },
        select: camposMensagem,
        orderBy: { id: 'desc' },
        take: 200,
      });
      return ultimas.reverse().map(paraTela);
    },
  },

  // { texto } | { arquivoId, texto? (legenda) } | { localizacao } — e { interna: true } para nota (só texto)
  POST: {
    permissao: 'atendimento.responder',
    executar: async (req, ctx, res) => {
      const conversa = await carregarConversa(ctx, idDaRota(req));
      const corpo = req.body ?? {};
      const interna = corpo.interna === true;
      const temArquivo = corpo.arquivoId !== undefined && corpo.arquivoId !== null;
      const temLocal = corpo.localizacao !== undefined && corpo.localizacao !== null;
      if (temArquivo && temLocal) throw new ErroHttp(400, 'Envie um arquivo ou uma localização, não os dois.');
      if (temLocal && typeof corpo.texto === 'string' && corpo.texto.trim()) throw new ErroHttp(400, 'Localização não leva texto.');
      if (interna && (temArquivo || temLocal)) throw new ErroHttp(400, 'Nota interna aceita só texto.');

      if (!interna) {
        if (conversa.status !== 'ATIVO') throw new ErroHttp(400, 'Assuma o atendimento antes de responder.');
        exigirDonoOuGestor(ctx, conversa);
      }

      // Monta (e valida) o conteúdo antes de qualquer consulta ao WhatsApp
      let conteudo: ConteudoSaida;
      if (temArquivo) {
        const arquivo = await arquivoParaEnviar(ctx, corpo.arquivoId);
        const legenda = texto(corpo.texto, { max: 1024, nome: 'Legenda' });
        const midia = tipoWhatsApp(arquivo.mime, arquivo.tamanho);
        // O WhatsApp não mostra legenda em áudio: recusar em vez de perder o texto sem avisar
        if (midia === 'audio' && legenda) throw new ErroHttp(400, 'Áudio não leva legenda.');
        conteudo = { tipo: 'midia', midia, arquivoId: arquivo.id, ...(legenda ? { legenda } : {}) };
      } else if (temLocal) {
        conteudo = { tipo: 'localizacao', localizacao: validarLocalizacao(corpo.localizacao) };
      } else {
        conteudo = { tipo: 'texto', texto: texto(corpo.texto, { obrigatorio: true, max: 4096, nome: 'Mensagem' }) };
      }

      if (!interna) {
        // Mostra na hora por que não vai sair (número sem acesso, fora da janela de 24h...)
        const contato = await prisma.contato.findUniqueOrThrow({ where: { id: conversa.contatoId }, select: { telefone: true } });
        const motivo = await motivoParaNaoEnviar({ ...conversa, contato }, new Date());
        if (motivo) throw new ErroHttp(400, motivo);
      }

      res.status(201);

      // Notas internas ficam só no painel
      if (interna && conteudo.tipo === 'texto') {
        const nota = await prisma.mensagem.create({
          data: { conversaId: conversa.id, direcao: 'SAIDA', origem: 'OPERADOR', texto: conteudo.texto, autorId: ctx.usuario.id, interna, status: 'ENVIADA' },
          select: camposMensagem,
        });
        return paraTela(nota);
      }

      // As demais entram na fila de saída do WhatsApp (lib/whatsapp/fila.ts)
      const { id } = await enfileirar({ conversaId: conversa.id, origem: 'OPERADOR', conteudo, autorId: ctx.usuario.id });
      return paraTela(await prisma.mensagem.findUniqueOrThrow({ where: { id }, select: camposMensagem }));
    },
  },
});
