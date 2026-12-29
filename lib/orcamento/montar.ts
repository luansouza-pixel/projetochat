// Contas da tela "Novo orçamento". O valor que vale é o do servidor (lib/orcamento/salvar.ts), que relê os preços do ERP.

/** Texto digitado → quantidade; null se inválida. "2,5" e "2.5" são dois e meio. */
export function lerQuantidadeItem(texto: string): number | null {
  const t = texto.trim();
  if (!/^\d{1,5}([.,]\d{1,3})?$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return n > 0 ? n : null;
}

/** Preço × quantidade em centavos inteiros (o ajuste cobre 1,005, que no computador é 1,00499…) */
export const totalDoItem = (preco: number, quantidade: number) => Math.round(preco * quantidade * 100 + 1e-6) / 100;
