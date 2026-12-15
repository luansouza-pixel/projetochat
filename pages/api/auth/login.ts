import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '../../../lib/prisma';
import { criarSessao, ipDaRequisicao } from '../../../lib/auth';
import { conferirSenha } from '../../../lib/senha';
import { responderErro } from '../../../lib/api';

// Limite simples de tentativas por IP+e-mail (memória do processo).
const JANELA_MS = 15 * 60 * 1000;
const MAX_TENTATIVAS = 10;
const tentativas = new Map<string, { qtd: number; inicio: number }>();

// Hash qualquer para gastar o mesmo tempo quando o e-mail não existe
const HASH_FALSO = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '==';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const senha = String(req.body?.senha || '');
    if (!email || !senha) return res.status(400).json({ erro: 'Informe e-mail e senha.' });

    const chave = `${ipDaRequisicao(req)}|${email}`;
    const agora = Date.now();
    const registro = tentativas.get(chave);
    if (registro && agora - registro.inicio < JANELA_MS && registro.qtd >= MAX_TENTATIVAS) {
      return res.status(429).json({ erro: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
    }

    const usuario = await prisma.usuario.findUnique({
      where: { email },
      include: { empresa: { select: { ativa: true } } },
    });
    const senhaOk = await conferirSenha(senha, usuario?.senhaHash || HASH_FALSO);

    if (!usuario || !senhaOk || !usuario.ativo || (usuario.empresa && !usuario.empresa.ativa && !usuario.superAdmin)) {
      const atual = registro && agora - registro.inicio < JANELA_MS ? registro : { qtd: 0, inicio: agora };
      tentativas.set(chave, { ...atual, qtd: atual.qtd + 1 });
      return res.status(401).json({ erro: 'E-mail ou senha inválidos.' });
    }

    tentativas.delete(chave);

    let empresaId = usuario.empresaId;
    if (usuario.superAdmin && !empresaId) {
      const primeira = await prisma.empresa.findFirst({ where: { ativa: true }, orderBy: { id: 'asc' } });
      empresaId = primeira?.id ?? null;
    }

    await criarSessao(req, res, { id: usuario.id, empresaId });
    await prisma.usuario.update({ where: { id: usuario.id }, data: { ultimoAcesso: new Date() } });
    await prisma.auditoria.create({
      data: { empresaId: usuario.empresaId, usuarioId: usuario.id, acao: 'login', entidade: 'usuario', entidadeId: String(usuario.id), ip: ipDaRequisicao(req) },
    });

    return res.status(200).json({ ok: true });
  } catch (erro) {
    return responderErro(res, erro);
  }
}
