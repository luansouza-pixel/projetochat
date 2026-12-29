// Catálogo único de permissões. Usado no servidor (bloqueio das APIs)
// e no front (esconder menus/botões). Não importa nada do servidor.

export const PERMISSOES = {
  'atendimento.ver': { grupo: 'Atendimento', nome: 'Ver conversas da fila e as próprias' },
  'atendimento.responder': { grupo: 'Atendimento', nome: 'Assumir e responder conversas' },
  'atendimento.todas': { grupo: 'Atendimento', nome: 'Ver conversas de todos os operadores' },
  'atendimento.transferir': { grupo: 'Atendimento', nome: 'Transferir / finalizar conversas de outros' },
  'interno.usar': { grupo: 'Atendimento', nome: 'Usar chat interno da equipe' },
  'contatos.gerenciar': { grupo: 'Atendimento', nome: 'Editar contatos e anotações' },
  'orcamentos.ver': { grupo: 'Atendimento', nome: 'Ver, criar e enviar orçamentos' },
  'supervisao.ver': { grupo: 'Gestão', nome: 'Painel de supervisão em tempo real' },
  'relatorios.ver': { grupo: 'Gestão', nome: 'Relatórios e BI' },
  'produtos.ver': { grupo: 'Catálogo', nome: 'Consultar produtos e estoque' },
  'produtos.gerenciar': { grupo: 'Catálogo', nome: 'Cadastrar produtos, preços e pedidos' },
  'config.empresa': { grupo: 'Configuração', nome: 'Dados da empresa e filiais' },
  'config.canais': { grupo: 'Configuração', nome: 'Números de WhatsApp / canais' },
  'config.usuarios': { grupo: 'Configuração', nome: 'Usuários da empresa' },
  'config.perfis': { grupo: 'Configuração', nome: 'Perfis e permissões' },
  'config.departamentos': { grupo: 'Configuração', nome: 'Departamentos' },
  'config.fluxos': { grupo: 'Configuração', nome: 'Fluxos do bot' },
  'acesso.autorizados': { grupo: 'Configuração', nome: 'Números autorizados no WhatsApp' },
  'integracoes.gerenciar': { grupo: 'Configuração', nome: 'Chaves de API e integrações' },
  'backup.gerenciar': { grupo: 'Configuração', nome: 'Backups' },
} as const;

export type Permissao = keyof typeof PERMISSOES;

export const TODAS_PERMISSOES = Object.keys(PERMISSOES) as Permissao[];

export function ehPermissaoValida(p: string): p is Permissao {
  return p in PERMISSOES;
}

/**
 * Permissões efetivas de um perfil. O "Administrador" padrão sempre tem todas,
 * inclusive as que forem criadas em versões futuras.
 */
export function permissoesDoPerfil(perfil: { nome: string; padrao: boolean; permissoes: string[] } | null | undefined): Permissao[] {
  if (!perfil) return [];
  if (perfil.padrao && perfil.nome === 'Administrador') return TODAS_PERMISSOES;
  return perfil.permissoes.filter(ehPermissaoValida);
}

/** Perfis criados automaticamente para toda empresa nova */
export const PERFIS_PADRAO: { nome: string; descricao: string; permissoes: Permissao[] }[] = [
  {
    nome: 'Administrador',
    descricao: 'Acesso total à empresa',
    permissoes: TODAS_PERMISSOES,
  },
  {
    nome: 'Supervisor',
    descricao: 'Acompanha a equipe, vê todas as conversas e relatórios',
    permissoes: [
      'atendimento.ver',
      'atendimento.responder',
      'atendimento.todas',
      'atendimento.transferir',
      'interno.usar',
      'contatos.gerenciar',
      'supervisao.ver',
      'relatorios.ver',
      'produtos.ver',
      'orcamentos.ver',
    ],
  },
  {
    nome: 'Operador',
    descricao: 'Atende a fila e as próprias conversas',
    permissoes: ['atendimento.ver', 'atendimento.responder', 'interno.usar', 'contatos.gerenciar', 'produtos.ver', 'orcamentos.ver'],
  },
];
