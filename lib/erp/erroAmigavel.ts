// Mensagem de erro do ERP em linguagem simples, para quem não administra a conexão.
// O nome do usuário da API do Sankhya não é segredo: é o que o TI precisa para liberar o acesso.

export function erroAmigavel(mensagem: string | null): string | null {
  if (mensagem === null) return null;
  if (/acesso negado/i.test(mensagem)) {
    const usuario = /usuario:\s*\d+\s*-\s*(.+?)\s*(?:\s-\s|$)/i.exec(mensagem)?.[1]?.trim();
    const entidade = /Atributo:\s*(\w+)/i.exec(mensagem)?.[1] ?? 'os dados';
    return `O usuário da API no Sankhya${usuario ? ` (${usuario})` : ''} não tem permissão para ler ${entidade}. Peça ao TI do Sankhya para liberar.`;
  }
  if (/não respondeu|servidor não encontrado|conexão recusada|não foi possível conectar|tempo esgotado|timeout/i.test(mensagem)) {
    return 'O Sankhya não respondeu. Tente de novo em alguns minutos.';
  }
  if (/recusou o login/i.test(mensagem)) return 'O Sankhya recusou o login da API. Confira as credenciais com o administrador.';
  return mensagem;
}
