import { erroAmigavel } from '../erp/erroAmigavel';
import type { ProdutoErp, TabelaPreco } from '../erp/tipos';
import { chamarGemini, type RespostaGemini } from './gemini';

// Assistente de produtos: entende texto livre com o Gemini e busca de verdade no ERP (ferramenta buscar_produtos).
// Sem Gemini (sem chave, cota, erro) usa a mensagem como texto de busca ("modo simples").
// Não depende da tela: serve ao painel agora e ao WhatsApp depois.

export type MensagemAssistente = { papel: 'usuario' | 'assistente'; texto: string };
export type RespostaAssistente = { texto: string; produtos: ProdutoErp[]; tabelas: TabelaPreco[]; modo: 'ia' | 'simples' };
export type Consulta = (busca: string) => Promise<{ produtos: ProdutoErp[]; tabelas: TabelaPreco[]; total?: number }>;

export const MAX_HISTORICO = 10;
const MAX_BUSCAS = 3;
const AVISO_SIMPLES = '(modo simples: IA indisponível)';

const INSTRUCAO = [
  'Você é o assistente de produtos de uma distribuidora de material elétrico, usado pela equipe de vendas.',
  'Responda em português do Brasil, de forma curta e direta.',
  'Para qualquer pergunta sobre código, nome, estoque ou preço de produto, use SEMPRE a ferramenta buscar_produtos.',
  'Nunca invente preço, quantidade ou código: use só o que a ferramenta devolver.',
  'A ferramenta mostra só parte dos itens (com saldo primeiro) quando totalEncontrado é maior que a lista: nesse caso avise e sugira refinar a busca.',
  'Se nada for encontrado, diga isso e sugira buscar pelo código ou por outra parte do nome.',
].join(' ');

const FERRAMENTA = {
  functionDeclarations: [
    {
      name: 'buscar_produtos',
      description: 'Busca produtos no ERP por código ou parte do nome',
      parameters: { type: 'OBJECT', properties: { busca: { type: 'STRING' } }, required: ['busca'] },
    },
  ],
};

/** O que vai ao Gemini de cada produto (sem nada além do necessário para responder) */
const resumoProduto = (p: ProdutoErp) => ({ codigo: p.codigo, nome: p.nome, unidade: p.unidade, estoque: p.estoque, precos: p.precos, estoquePorFilial: p.estoquePorFilial });

class ErroDaConsulta extends Error {}

async function consultarComErro(consultar: Consulta, busca: string) {
  try {
    return await consultar(busca);
  } catch (e) {
    if (e instanceof Error && ['ErroErp', 'ErroSemPermissao', 'ErroConexaoErp'].includes(e.name)) throw new ErroDaConsulta(erroAmigavel(e.message) ?? e.message);
    throw e;
  }
}

async function modoSimples(historico: MensagemAssistente[], consultar: Consulta): Promise<RespostaAssistente> {
  const termo = [...historico].reverse().find((m) => m.papel === 'usuario')?.texto.trim() ?? '';
  try {
    const { produtos, tabelas, total = produtos.length } = await consultarComErro(consultar, termo);
    const texto = produtos.length
      ? `Encontrei ${total} produto(s) para "${termo}"${total > produtos.length ? `; mostrando ${produtos.length}, com saldo primeiro` : ''}. ${AVISO_SIMPLES}`
      : `Não encontrei produtos para "${termo}". Tente o código ou outra parte do nome. ${AVISO_SIMPLES}`;
    return { texto, produtos, tabelas, modo: 'simples' };
  } catch (e) {
    if (e instanceof ErroDaConsulta) return { texto: e.message, produtos: [], tabelas: [], modo: 'simples' };
    throw e;
  }
}

export async function responderAssistente(
  historico: MensagemAssistente[],
  dep: { consultar: Consulta; chave?: string; modelo?: string; fetchImpl?: typeof fetch },
): Promise<RespostaAssistente> {
  if (!dep.chave) return modoSimples(historico, dep.consultar);

  const contents: RespostaGemini[] = historico.slice(-MAX_HISTORICO).map((m) => ({ role: m.papel === 'usuario' ? 'user' : 'model', parts: [{ text: m.texto }] }));
  const produtos = new Map<string, ProdutoErp>();
  let tabelas: TabelaPreco[] = [];
  try {
    for (let volta = 0; volta <= MAX_BUSCAS; volta++) {
      const r = await chamarGemini(
        { systemInstruction: { parts: [{ text: INSTRUCAO }] }, contents, tools: [FERRAMENTA] },
        { chave: dep.chave, modelo: dep.modelo ?? 'gemini-flash-lite-latest', fetchImpl: dep.fetchImpl },
      );
      const conteudo = r?.candidates?.[0]?.content;
      const partes: RespostaGemini[] = Array.isArray(conteudo?.parts) ? conteudo.parts : [];
      const pedido = partes.find((p) => p?.functionCall?.name === 'buscar_produtos')?.functionCall;
      if (!pedido) {
        const texto = partes.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('').trim();
        if (!texto) break;
        return { texto, produtos: [...produtos.values()], tabelas, modo: 'ia' };
      }
      if (volta === MAX_BUSCAS) break; // pediu uma 4ª busca: desiste da IA nesta pergunta
      const busca = String(pedido.args?.busca ?? '').slice(0, 100);
      const achados = await consultarComErro(dep.consultar, busca);
      tabelas = achados.tabelas;
      for (const p of achados.produtos) produtos.set(p.codigo, p);
      contents.push({ role: 'model', parts: partes });
      contents.push({ role: 'user', parts: [{ functionResponse: { name: 'buscar_produtos', response: { totalEncontrado: achados.total ?? achados.produtos.length, produtos: achados.produtos.map(resumoProduto) } } }] });
    }
  } catch (e) {
    if (e instanceof ErroDaConsulta) return { texto: e.message, produtos: [], tabelas: [], modo: 'ia' };
    // Gemini fora (HTTP, rede, tempo): segue no modo simples, sem repassar a mensagem (pode conter a URL)
    console.error('[assistente] Gemini indisponível:', e instanceof Error ? e.name : 'erro');
  }
  return modoSimples(historico, dep.consultar);
}
