import React, { useState } from 'react';
import type { Permissao } from '../../lib/permissoes';
import { podeSair } from '../../lib/saida';
import { useSessao } from '../Sessao';
import { useUi } from '../ui';
import { ConfigAutorizados } from './ConfigAutorizados';
import { ConfigCanais } from './ConfigCanais';
import { ConfigDepartamentos } from './ConfigDepartamentos';
import { ConfigEmpresas } from './ConfigEmpresas';
import { ConfigErp } from './ConfigErp';
import { ConfigFiliais } from './ConfigFiliais';
import { ConfigFluxo } from './fluxo/ConfigFluxo';
import { ConfigPerfis } from './ConfigPerfis';
import { ConfigUsuarios } from './ConfigUsuarios';
import { MinhaConta } from './MinhaConta';

type ItemMenu = { id: string; nome: string; permissao?: Permissao; superAdmin?: boolean; tela: React.ComponentType };

const GRUPOS: { label: string; items: ItemMenu[] }[] = [
  {
    label: 'CONTA',
    items: [
      { id: 'perfil', nome: 'Perfil da Conta', tela: MinhaConta },
      { id: 'empresas', nome: 'Empresas', superAdmin: true, tela: ConfigEmpresas },
      { id: 'filiais', nome: 'Filiais', permissao: 'config.empresa', tela: ConfigFiliais },
    ],
  },
  {
    label: 'ATENDIMENTO',
    items: [
      { id: 'numeros', nome: 'Canais de WhatsApp', permissao: 'config.canais', tela: ConfigCanais },
      { id: 'usuarios', nome: 'Usuários', permissao: 'config.usuarios', tela: ConfigUsuarios },
      { id: 'perfis', nome: 'Perfis e Permissões', permissao: 'config.perfis', tela: ConfigPerfis },
      { id: 'departamentos', nome: 'Departamentos', permissao: 'config.departamentos', tela: ConfigDepartamentos },
      { id: 'autorizados', nome: 'Números autorizados', permissao: 'acesso.autorizados', tela: ConfigAutorizados },
    ],
  },
  {
    label: 'AUTOMAÇÃO',
    items: [{ id: 'fluxo', nome: 'Fluxo do Bot', permissao: 'config.fluxos', tela: ConfigFluxo }],
  },
  {
    label: 'INTEGRAÇÕES',
    items: [{ id: 'erp', nome: 'Integração ERP', permissao: 'integracoes.gerenciar', tela: ConfigErp }],
  },
];

export function TelaConfiguracoes() {
  const { cores, isMobile } = useUi();
  const { sessao, pode } = useSessao();

  const visivel = (item: ItemMenu) => (item.superAdmin ? sessao.usuario.superAdmin : !item.permissao || pode(item.permissao));
  const grupos = GRUPOS.map((g) => ({ ...g, items: g.items.filter(visivel) })).filter((g) => g.items.length);
  const todos = grupos.flatMap((g) => g.items);
  const [abaId, setAbaSelecionada] = useState(() => todos.find((i) => i.id === 'filiais' || i.id === 'empresas')?.id || 'perfil');
  // A tela aberta pode ter alterações não salvas (fluxo do bot): pergunta antes de trocar
  const setAbaId = (id: string) => id !== abaId && podeSair() && setAbaSelecionada(id);
  const atual = todos.find((i) => i.id === abaId) || todos[0];
  const Tela = atual.tela;

  return (
    <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', height: '100%' }}>
      {isMobile ? (
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', padding: '12px 16px', backgroundColor: cores.bgPanel, borderBottom: `1px solid ${cores.border}`, flexShrink: 0 }}>
          {todos.map((item) => (
            <button key={item.id} type="button" onClick={() => setAbaId(item.id)} style={{ padding: '8px 14px', borderRadius: 20, border: `1px solid ${abaId === item.id ? cores.accent : cores.border}`, backgroundColor: abaId === item.id ? cores.accent : cores.bgHover, color: abaId === item.id ? '#FFF' : cores.textMain, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer' }}>
              {item.nome}
            </button>
          ))}
        </div>
      ) : (
        <div style={{ width: 240, backgroundColor: cores.bgPanel, borderRight: `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
          <div style={{ padding: 20, borderBottom: `1px solid ${cores.border}` }}>
            <h3 style={{ color: cores.textMain, margin: 0, fontSize: 16 }}>Configurações</h3>
          </div>
          <div style={{ padding: 14, flex: 1, overflowY: 'auto' }}>
            {grupos.map((grupo) => (
              <div key={grupo.label} style={{ marginBottom: 20 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: cores.textMuted, marginBottom: 6, paddingLeft: 10, letterSpacing: 0.8 }}>{grupo.label}</div>
                {grupo.items.map((item) => (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setAbaId(item.id)}
                    onKeyDown={(e) => e.key === 'Enter' && setAbaId(item.id)}
                    style={{ padding: '9px 10px', borderRadius: 8, color: abaId === item.id ? cores.accent : cores.textMain, backgroundColor: abaId === item.id ? cores.accent + '14' : 'transparent', fontWeight: abaId === item.id ? 600 : 500, cursor: 'pointer', fontSize: 14, marginBottom: 2 }}
                  >
                    {item.nome}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ flex: 1, padding: isMobile ? 16 : 32, overflowY: 'auto', backgroundColor: cores.bgScreen }}>
        <Tela />
      </div>
    </div>
  );
}
