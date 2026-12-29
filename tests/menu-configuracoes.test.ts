import { describe, expect, test } from 'vitest';
import { GRUPOS_CONFIG, gruposVisiveis } from '../lib/menuConfiguracoes';
import type { Permissao } from '../lib/permissoes';

const ids = (grupos: typeof GRUPOS_CONFIG) => grupos.map((g) => [g.label, g.items.map((i) => i.id)]);

describe('menu de Configurações', () => {
  test('WhatsApp e chats ficam juntos, separados de empresa e integrações', () => {
    expect(ids(GRUPOS_CONFIG)).toEqual([
      ['CONTA', ['perfil']],
      ['EMPRESA', ['empresas', 'filiais', 'usuarios', 'perfis', 'departamentos']],
      ['WHATSAPP E CHATS', ['numeros', 'autorizados', 'fluxo', 'respostas']],
      ['INTEGRAÇÕES', ['erp']],
    ]);
  });

  test('esconde itens sem permissão e grupos que ficam vazios', () => {
    const pode = (p: Permissao) => p === 'config.canais';
    expect(ids(gruposVisiveis({ superAdmin: false, pode }))).toEqual([
      ['CONTA', ['perfil']],
      ['WHATSAPP E CHATS', ['numeros']],
    ]);
  });

  test('Empresas aparece só para o administrador da plataforma', () => {
    const nada = () => false;
    expect(ids(gruposVisiveis({ superAdmin: true, pode: nada }))).toEqual([
      ['CONTA', ['perfil']],
      ['EMPRESA', ['empresas']],
    ]);
  });
});
