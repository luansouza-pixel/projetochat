import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '../../lib/prisma';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // MÉTODO GET: Busca todas as empresas no banco
  if (req.method === 'GET') {
    try {
      const empresas = await prisma.empresa.findMany({
        orderBy: { criadoEm: 'desc' }, // Traz as mais recentes primeiro
      });
      return res.status(200).json(empresas);
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: 'Erro ao buscar empresas' });
    }
  }

  // MÉTODO POST: Cria uma nova empresa no banco
  if (req.method === 'POST') {
    try {
      const { nome, cnpj, numeroWpp, plano } = req.body;

      const novaEmpresa = await prisma.empresa.create({
        data: {
          nome,
          cnpj,
          numeroWpp,
          plano,
          ativa: true,
        },
      });
      return res.status(201).json(novaEmpresa);
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: 'Erro ao criar a empresa. Verifique se o CNPJ já existe.' });
    }
  }

  // Se tentar acessar com outro método (PUT, DELETE), bloqueia
  res.setHeader('Allow', ['GET', 'POST']);
  res.status(405).end(`Método ${req.method} Não Permitido`);
}