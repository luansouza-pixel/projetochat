import type { NextApiRequest, NextApiResponse } from 'next';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  const { mensagem, instrucoes } = req.body;
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(200).json({
      resposta: '⚠️ Chave GEMINI_API_KEY não encontrada no arquivo .env. Adicione sua chave e reinicie o servidor.',
    });
  }

  const promptSistema =
    instrucoes ||
    'Você é o assistente virtual da FutureChat. Seja objetivo, educado, responda em português e ajude o cliente com dúvidas sobre planos, suporte e atendimento.';

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: promptSistema }] },
          contents: [{ role: 'user', parts: [{ text: mensagem }] }],
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error('Erro Gemini:', data);
      return res.status(500).json({ erro: data.error?.message || 'Erro ao consultar a IA' });
    }

    const texto = data.candidates?.[0]?.content?.parts?.[0]?.text || 'Não consegui gerar uma resposta.';
    return res.status(200).json({ resposta: texto });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Falha de conexão com a API do Gemini.' });
  }
}