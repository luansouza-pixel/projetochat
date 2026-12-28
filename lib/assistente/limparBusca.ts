import { normalizar } from '../fluxo/motor';

const PALAVRAS = new Set(
  'oi ola bom boa dia tarde noite tem teria voces vc vcs ai quero queria preciso qual quanto custa preco valor estoque o a os as do da de um uma por favor me ver'.split(' '),
);
const PONTAS = /^[\s.,;:!?]+|[\s.,;:!?]+$/g;

/** Tira das pontas saudações, palavras de pedido e pontuação: "Bom dia, tem cabo pp?" → "cabo pp". O miolo fica como digitado. */
export function limparBusca(texto: string): string {
  const palavras = texto.replace(PONTAS, '').split(/\s+/);
  const sobra = (p: string | undefined) => p !== undefined && (p.replace(PONTAS, '') === '' || PALAVRAS.has(normalizar(p.replace(PONTAS, ''))));
  while (palavras.length && sobra(palavras[0])) palavras.shift();
  while (palavras.length && sobra(palavras[palavras.length - 1])) palavras.pop();
  return palavras.join(' ').replace(PONTAS, '');
}
