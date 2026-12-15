// Aviso de alterações não salvas ao trocar de tela dentro do painel. A troca de tela é estado do
// React (o navegador não avisa sozinho); fechar ou recarregar a aba fica com o beforeunload da tela.

/** Devolve o aviso quando há algo a perder; null quando pode sair */
type Verificacao = () => string | null;

const verificacoes = new Set<Verificacao>();

export function protegerSaida(verificar: Verificacao): () => void {
  verificacoes.add(verificar);
  return () => {
    verificacoes.delete(verificar);
  };
}

/** true = pode trocar de tela (nada pendente, ou a pessoa confirmou que quer sair) */
export function podeSair(confirmar: (aviso: string) => boolean = (aviso) => window.confirm(aviso)): boolean {
  for (const verificar of verificacoes) {
    const aviso = verificar();
    if (aviso && !confirmar(aviso)) return false;
  }
  return true;
}
