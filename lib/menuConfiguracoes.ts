// Menu de Configurações: tudo de WhatsApp e chats num só grupo, integrações em outro.
// Só dados (sem telas), para o front e os testes; TelaConfiguracoes liga cada id à sua tela.
import type { Permissao } from './permissoes';

export type ItemConfig = { id: string; nome: string; permissao?: Permissao; superAdmin?: boolean };
export type GrupoConfig = { label: string; items: ItemConfig[] };

export const GRUPOS_CONFIG: GrupoConfig[] = [
  { label: 'CONTA', items: [{ id: 'perfil', nome: 'Meu perfil' }] },
  {
    label: 'EMPRESA',
    items: [
      { id: 'empresas', nome: 'Empresas', superAdmin: true },
      { id: 'filiais', nome: 'Filiais', permissao: 'config.empresa' },
      { id: 'usuarios', nome: 'Usuários', permissao: 'config.usuarios' },
      { id: 'perfis', nome: 'Perfis e permissões', permissao: 'config.perfis' },
      { id: 'departamentos', nome: 'Departamentos', permissao: 'config.departamentos' },
    ],
  },
  {
    label: 'WHATSAPP E CHATS',
    items: [
      { id: 'numeros', nome: 'Canais de WhatsApp', permissao: 'config.canais' },
      { id: 'autorizados', nome: 'Números autorizados', permissao: 'acesso.autorizados' },
      { id: 'fluxo', nome: 'Fluxo do bot', permissao: 'config.fluxos' },
      { id: 'respostas', nome: 'Respostas rápidas', permissao: 'atendimento.transferir' },
    ],
  },
  { label: 'INTEGRAÇÕES', items: [{ id: 'erp', nome: 'Integração ERP', permissao: 'integracoes.gerenciar' }] },
];

/** Grupos que o usuário vê: sem os itens que ele não pode abrir e sem grupos vazios */
export function gruposVisiveis(quem: { superAdmin: boolean; pode: (p: Permissao) => boolean }): GrupoConfig[] {
  const visivel = (item: ItemConfig) => (item.superAdmin ? quem.superAdmin : !item.permissao || quem.pode(item.permissao));
  return GRUPOS_CONFIG.map((g) => ({ ...g, items: g.items.filter(visivel) })).filter((g) => g.items.length);
}
