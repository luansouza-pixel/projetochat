import type { NextApiRequest, NextApiResponse } from 'next';
import { encerrarSessao } from '../../../lib/auth';
import { responderErro } from '../../../lib/api';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ erro: 'Método não permitido' });
  }
  try {
    await encerrarSessao(req, res);
    return res.status(200).json({ ok: true });
  } catch (erro) {
    return responderErro(res, erro);
  }
}
