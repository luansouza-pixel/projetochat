import React, { useState } from 'react';
import { gruposVisiveis } from '../../lib/menuConfiguracoes';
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
import { ConfigRespostas } from './ConfigRespostas';
import { ConfigUsuarios } from './ConfigUsuarios';
import { MinhaConta } from './MinhaConta';

// Grupos e nomes em lib/menuConfiguracoes.ts; aqui só a tela de cada item
const TELAS: Record<string, React.ComponentType> = {
  perfil: MinhaConta,
  empresas: ConfigEmpresas,
  filiais: ConfigFiliais,
  usuarios: ConfigUsuarios,
  perfis: ConfigPerfis,
  departamentos: ConfigDepartamentos,
  numeros: ConfigCanais,
  autorizados: ConfigAutorizados,
  fluxo: ConfigFluxo,
  respostas: ConfigRespostas,
  erp: ConfigErp,
};

export function TelaConfiguracoes() {
  const { cores, isMobile } = useUi();
  const { sessao, pode } = useSessao();

  const grupos = gruposVisiveis({ superAdmin: sessao.usuario.superAdmin, pode });
  const todos = grupos.flatMap((g) => g.items);
  const [abaId, setAbaSelecionada] = useState(() => todos.find((i) => i.id === 'filiais' || i.id === 'empresas')?.id || 'perfil');
  // A tela aberta pode ter alterações não salvas (fluxo do bot): pergunta antes de trocar
  const setAbaId = (id: string) => id !== abaId && podeSair() && setAbaSelecionada(id);
  const atual = todos.find((i) => i.id === abaId) || todos[0];
  const Tela = TELAS[atual.id];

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
                    style={{ padding: '9px 10px', borderRadius: 8, color: abaId === item.id ? cores.accentTexto : cores.textMain, backgroundColor: abaId === item.id ? cores.accent + '14' : 'transparent', fontWeight: abaId === item.id ? 600 : 500, cursor: 'pointer', fontSize: 14, marginBottom: 2 }}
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
