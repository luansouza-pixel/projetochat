import React, { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import { TelaMensagens } from '../components/chat/TelaMensagens';
import { TelaConfiguracoes } from '../components/config/TelaConfiguracoes';
import { ConsultaProdutos } from '../components/ConsultaProdutos';
import { Icones } from '../components/Icones';
import { BotaoInstalarApp } from '../components/InstalarApp';
import { SessaoProvider, useSessao } from '../components/Sessao';
import { TelaEstoque } from '../components/TelaEstoque';
import { TelaOrcamentos } from '../components/TelaOrcamentos';
import { TelaSupervisao } from '../components/TelaSupervisao';
import { UiProvider, useUi } from '../components/ui';
import type { Permissao } from '../lib/permissoes';
import { podeSair } from '../lib/saida';

type Aba = 'supervisao' | 'mensagens' | 'estoque' | 'orcamentos' | 'relatorios' | 'configuracoes';

const MENU: { id: Aba; icon: React.ReactNode; label: string; permissao?: Permissao }[] = [
  { id: 'supervisao', icon: Icones.supervisao, label: 'Supervisão', permissao: 'supervisao.ver' },
  { id: 'mensagens', icon: Icones.mensagens, label: 'Mensagens', permissao: 'atendimento.ver' },
  { id: 'estoque', icon: Icones.estoque, label: 'Estoque', permissao: 'produtos.ver' },
  { id: 'orcamentos', icon: Icones.orcamentos, label: 'Orçamentos', permissao: 'orcamentos.ver' },
  { id: 'relatorios', icon: Icones.relatorios, label: 'Relatórios', permissao: 'relatorios.ver' },
  { id: 'configuracoes', icon: Icones.config, label: 'Configurações' },
];

function Painel() {
  const { cores, isMobile, temaEscuro, alternarTema } = useUi();
  const { sessao, pode, trocarEmpresa, sair } = useSessao();
  const semEmpresa = !sessao.empresa;
  const itens = MENU.filter((m) => !m.permissao || (pode(m.permissao) && !semEmpresa));

  const [abaAtiva, setAbaAtiva] = useState<Aba>(() => itens.find((i) => i.id === 'mensagens')?.id || itens[0].id);
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);
  const [menuRecolhido, setMenuRecolhido] = useState(false);
  const [consultaAberta, setConsultaAberta] = useState(false);
  const fecharConsulta = useCallback(() => setConsultaAberta(false), []);
  const podeConsultar = pode('produtos.ver') && !semEmpresa;

  // Ctrl + K (ou Cmd + K): consulta ao ERP por cima de qualquer tela
  useEffect(() => {
    if (!podeConsultar) return;
    const atalho = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (!e.repeat) setConsultaAberta((aberta) => !aberta);
    };
    window.addEventListener('keydown', atalho);
    return () => window.removeEventListener('keydown', atalho);
  }, [podeConsultar]);

  const sidebarCompacta = !isMobile && menuRecolhido;
  const inicial = sessao.usuario.nome.charAt(0);

  const selecionarAba = (id: Aba) => {
    // A tela aberta pode ter alterações não salvas (fluxo do bot): pergunta antes de trocar
    if (id !== abaAtiva && !podeSair()) return;
    setAbaAtiva(id);
    if (isMobile) setMenuMobileAberto(false);
  };

  const conteudoSidebar = (
    <>
      <div style={{ height: 60, padding: sidebarCompacta ? 0 : '0 18px', borderBottom: `1px solid ${cores.border}`, display: 'flex', justifyContent: sidebarCompacta ? 'center' : 'space-between', alignItems: 'center' }}>
        {!sidebarCompacta && <h2 style={{ fontSize: 19, fontWeight: 700, color: cores.accentTexto, margin: 0, letterSpacing: -0.5 }}>FutureChat</h2>}
        {isMobile ? (
          <button type="button" aria-label="Fechar menu" onClick={() => setMenuMobileAberto(false)} style={{ background: 'none', border: 'none', color: cores.textMuted, cursor: 'pointer', display: 'flex' }}>{Icones.fechar}</button>
        ) : (
          <button
            type="button"
            onClick={() => setMenuRecolhido(!menuRecolhido)}
            title={sidebarCompacta ? 'Expandir menu' : 'Recolher menu'}
            aria-label={sidebarCompacta ? 'Expandir menu' : 'Recolher menu'}
            style={{ background: cores.bgSubtle, border: 'none', color: cores.textMuted, cursor: 'pointer', width: 30, height: 30, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {sidebarCompacta ? Icones.expandir : Icones.recolher}
          </button>
        )}
      </div>

      {/* Empresa em uso (o super admin pode alternar) */}
      {!sidebarCompacta && (
        <div style={{ padding: '12px 16px 0' }}>
          {sessao.usuario.superAdmin && sessao.empresas ? (
            <select
              aria-label="Empresa em uso"
              value={sessao.empresa?.id || ''}
              onChange={(e) => e.target.value && podeSair() && trocarEmpresa(Number(e.target.value))}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: `1px solid ${cores.border}`, backgroundColor: cores.bgSubtle, color: cores.textMain, fontSize: 12, fontWeight: 600 }}
            >
              <option value="">Selecione a empresa...</option>
              {sessao.empresas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
            </select>
          ) : (
            <div style={{ fontSize: 12, fontWeight: 600, color: cores.textMuted, padding: '0 4px' }}>{sessao.empresa?.nome}</div>
          )}
        </div>
      )}

      <ul style={{ listStyle: 'none', padding: sidebarCompacta ? '12px 8px' : 12, margin: 0, flex: 1 }}>
        {itens.map((item) => {
          const ativo = abaAtiva === item.id;
          return (
            <li
              key={item.id}
              role="button"
              tabIndex={0}
              title={sidebarCompacta ? item.label : ''}
              onClick={() => selecionarAba(item.id)}
              onKeyDown={(e) => e.key === 'Enter' && selecionarAba(item.id)}
              style={{ padding: sidebarCompacta ? '12px 0' : '11px 14px', justifyContent: sidebarCompacta ? 'center' : 'flex-start', backgroundColor: ativo ? cores.accent + '14' : 'transparent', color: ativo ? cores.accentTexto : cores.textMuted, borderRadius: 8, marginBottom: 4, cursor: 'pointer', fontWeight: ativo ? 600 : 500, display: 'flex', alignItems: 'center', gap: 12, fontSize: 14 }}
            >
              {item.icon} {!sidebarCompacta && item.label}
            </li>
          );
        })}
      </ul>

      <div style={{ padding: sidebarCompacta ? '12px 8px' : 16, borderTop: `1px solid ${cores.border}` }}>
        <BotaoInstalarApp compacto={sidebarCompacta} />
        <div
          role="button"
          tabIndex={0}
          onClick={alternarTema}
          onKeyDown={(e) => e.key === 'Enter' && alternarTema()}
          title={temaEscuro ? 'Modo Claro' : 'Modo Escuro'}
          style={{ display: 'flex', alignItems: 'center', justifyContent: sidebarCompacta ? 'center' : 'flex-start', gap: 10, cursor: 'pointer', marginBottom: 14, padding: 8, borderRadius: 8, backgroundColor: cores.bgSubtle }}
        >
          <div style={{ color: cores.textMain, display: 'flex' }}>{temaEscuro ? Icones.sol : Icones.lua}</div>
          {!sidebarCompacta && <span style={{ color: cores.textMain, fontSize: 13, fontWeight: 500 }}>{temaEscuro ? 'Modo Claro' : 'Modo Escuro'}</span>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: sidebarCompacta ? 'center' : 'flex-start', gap: 10 }}>
          <div style={{ width: 36, height: 36, flexShrink: 0, borderRadius: '50%', backgroundColor: cores.accent, color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 14 }}>
            {inicial}
          </div>
          {!sidebarCompacta && (
            <>
              <div style={{ overflow: 'hidden', flex: 1 }}>
                <span style={{ display: 'block', color: cores.textMain, fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sessao.usuario.nome}</span>
                <span style={{ color: cores.success, fontSize: 11, fontWeight: 600 }}>● {sessao.perfil || 'Online'}</span>
              </div>
              <button type="button" title="Sair" aria-label="Sair" onClick={() => podeSair() && sair()} style={{ background: 'none', border: 'none', color: cores.textMuted, cursor: 'pointer', display: 'flex' }}>
                {Icones.sair}
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );

  const semPadding = abaAtiva === 'configuracoes' || abaAtiva === 'mensagens';

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: isMobile ? 'column' : 'row', height: '100dvh', width: '100vw', backgroundColor: cores.bgScreen, overflow: 'hidden' }}>
      {isMobile && (
        <header style={{ height: 56, backgroundColor: cores.bgPanel, borderBottom: `1px solid ${cores.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', flexShrink: 0, zIndex: 20 }}>
          <button type="button" aria-label="Abrir menu" onClick={() => setMenuMobileAberto(true)} style={{ background: 'none', border: 'none', color: cores.textMain, cursor: 'pointer', display: 'flex' }}>{Icones.menu}</button>
          <span style={{ fontSize: 18, fontWeight: 800, color: cores.accentTexto }}>FutureChat</span>
          <div style={{ width: 32, height: 32, borderRadius: '50%', backgroundColor: cores.accent, color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 'bold' }}>{inicial}</div>
        </header>
      )}

      {isMobile && menuMobileAberto && <div onClick={() => setMenuMobileAberto(false)} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 90 }} />}

      <nav
        style={
          isMobile
            ? { position: 'fixed', top: 0, bottom: 0, left: 0, width: 250, backgroundColor: cores.bgPanel, borderRight: `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', zIndex: 100, transform: menuMobileAberto ? 'translateX(0)' : 'translateX(-100%)', transition: 'transform 0.25s ease' }
            : { width: sidebarCompacta ? 68 : 230, backgroundColor: cores.bgPanel, borderRight: `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', flexShrink: 0, transition: 'width 0.2s ease', zIndex: 10 }
        }
      >
        {conteudoSidebar}
      </nav>

      <main style={{ flex: 1, padding: semPadding ? 0 : 24, overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{ flex: 1, minHeight: 0 }}>
          {abaAtiva === 'mensagens' && <TelaMensagens aoConsultar={() => setConsultaAberta(true)} />}
          {abaAtiva === 'configuracoes' && <TelaConfiguracoes />}
          {abaAtiva === 'supervisao' && <TelaSupervisao />}
          {abaAtiva === 'estoque' && <TelaEstoque />}
          {abaAtiva === 'orcamentos' && <TelaOrcamentos />}
          {abaAtiva === 'relatorios' && <div style={{ color: cores.textMuted }}>Relatórios e BI chegam na fase 4 (veja docs/ROADMAP.md).</div>}
        </div>
      </main>
      {consultaAberta && podeConsultar && <ConsultaProdutos aoFechar={fecharConsulta} />}
    </div>
  );
}

function Carregando() {
  return <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B' }}>Carregando...</div>;
}

export default function FutureChat() {
  return (
    <>
      <Head>
        <title>FutureChat</title>
      </Head>
      <UiProvider>
        <SessaoProvider carregando={<Carregando />}>
          <Painel />
        </SessaoProvider>
      </UiProvider>
    </>
  );
}
