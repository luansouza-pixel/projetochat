import React, { useEffect, useState } from 'react';
import { formatarHora, useDados } from '../../lib/cliente';
import { Icones } from '../Icones';
import { useSessao } from '../Sessao';
import { useUi } from '../ui';
import { AreaConversa } from './AreaConversa';
import { AssistenteProdutos } from './AssistenteProdutos';
import { ChatInterno } from './ChatInterno';
import type { ConversaLista, UsuarioResumo } from './tipos';

type Aba = 'ATIVO' | 'FILA' | 'INTERNO';

export function TelaMensagens() {
  const { cores, isMobile, temaEscuro } = useUi();
  const { pode, sessao } = useSessao();
  const [aba, setAba] = useState<Aba>('ATIVO');
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [selecionadoId, setSelecionadoIdBruto] = useState<number | null>(null);
  // O assistente é aberto à parte (não tem id de conversa); abrir um fecha o outro
  const [assistenteAberto, setAssistenteAberto] = useState(false);
  const setSelecionadoId = (id: number | null) => {
    setSelecionadoIdBruto(id);
    if (id !== null) setAssistenteAberto(false);
  };
  const abrirAssistente = () => {
    setSelecionadoIdBruto(null);
    setAssistenteAberto(true);
  };

  // aplica a busca 400ms depois da última tecla
  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(busca.trim()), 400);
    return () => clearTimeout(t);
  }, [busca]);

  const urlLista = aba === 'INTERNO' ? null : `/api/conversas?status=${aba}&busca=${encodeURIComponent(buscaAplicada)}`;
  const lista = useDados<{ conversas: ConversaLista[]; contagem: Record<string, number> }>(urlLista, 5000);
  const usuarios = useDados<UsuarioResumo[]>(aba === 'INTERNO' ? '/api/usuarios' : null);
  const naoLidasInternas = useDados<Record<string, number>>(pode('interno.usar') ? '/api/interno' : null, 8000);

  const contagem = lista.dados?.contagem || {};
  const totalInternas = Object.values(naoLidasInternas.dados || {}).reduce((a, b) => a + b, 0);

  const trocarAba = (nova: Aba) => {
    setAba(nova);
    setSelecionadoId(null);
  };

  type Item = { id: number; nome: string; texto: string; tempo: string; naoLidas: number; detalhe?: string };
  let itens: Item[] = [];
  if (aba === 'INTERNO') {
    const termo = busca.toLowerCase();
    itens = (usuarios.dados || [])
      .filter((u) => u.id !== sessao.usuario.id && u.nome.toLowerCase().includes(termo))
      .map((u) => ({ id: u.id, nome: u.nome, texto: 'Chat interno', tempo: '', naoLidas: naoLidasInternas.dados?.[u.id] || 0 }));
  } else {
    itens = (lista.dados?.conversas || []).map((c) => ({
      id: c.id,
      nome: c.contato.nome,
      texto: c.ultimaMensagem || '...',
      tempo: formatarHora(c.ultimaMensagemEm),
      naoLidas: c.naoLidas,
      detalhe: [c.departamento?.nome, aba === 'ATIVO' && c.operador && c.operador.id !== sessao.usuario.id ? c.operador.nome : null]
        .filter(Boolean)
        .join(' • '),
    }));
  }

  const isInterno = aba === 'INTERNO';
  const comAssistente = !isInterno && pode('produtos.ver');
  const aberto = Boolean(selecionadoId) || (comAssistente && assistenteAberto);
  const mostrarLista = !isMobile || !aberto;
  const mostrarChat = !isMobile || aberto;

  const tabBtnStyle = (nome: Aba): React.CSSProperties => ({
    flex: 1,
    padding: '7px 4px',
    borderRadius: 6,
    border: 'none',
    backgroundColor: aba === nome ? (nome === 'INTERNO' ? cores.interno : cores.bgPanel) : 'transparent',
    color: aba === nome ? (nome === 'INTERNO' ? '#FFF' : cores.textMain) : cores.textMuted,
    fontWeight: 600,
    cursor: 'pointer',
    transition: '0.2s',
    boxShadow: aba === nome ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
    fontSize: 12,
  });

  return (
    <div style={{ display: 'flex', height: '100%', backgroundColor: cores.bgPanel, overflow: 'hidden' }}>
      {mostrarLista && (
        <div style={{ width: isMobile ? '100%' : 300, borderRight: isMobile ? 'none' : `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
          <div style={{ padding: 14, borderBottom: `1px solid ${cores.border}` }}>
            <div style={{ display: 'flex', backgroundColor: cores.bgSubtle, borderRadius: 8, padding: 3, marginBottom: 10, gap: 3 }}>
              <button type="button" onClick={() => trocarAba('ATIVO')} style={tabBtnStyle('ATIVO')}>Ativos ({contagem.ATIVO || 0})</button>
              <button type="button" onClick={() => trocarAba('FILA')} style={tabBtnStyle('FILA')}>Fila ({contagem.FILA || 0})</button>
              {pode('interno.usar') && (
                <button type="button" onClick={() => trocarAba('INTERNO')} style={tabBtnStyle('INTERNO')}>
                  Interno{totalInternas > 0 ? ` (${totalInternas})` : ''}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', backgroundColor: cores.bgSubtle, borderRadius: 8, padding: '8px 12px' }}>
              <span style={{ color: cores.textMuted, marginRight: 8, display: 'flex' }}>{Icones.busca}</span>
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder={isInterno ? 'Buscar colega...' : 'Buscar nome, telefone ou protocolo...'}
                style={{ width: '100%', border: 'none', outline: 'none', backgroundColor: 'transparent', color: cores.textMain, fontSize: 13 }}
              />
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {comAssistente && (
              <div
                role="button"
                tabIndex={0}
                onClick={abrirAssistente}
                onKeyDown={(e) => e.key === 'Enter' && abrirAssistente()}
                style={{
                  padding: '13px 16px',
                  borderBottom: `1px solid ${cores.border}`,
                  borderLeft: assistenteAberto ? `3px solid ${cores.accent}` : '3px solid transparent',
                  backgroundColor: assistenteAberto ? (temaEscuro ? '#1E293B' : '#EFF6FF') : 'transparent',
                  cursor: 'pointer',
                  display: 'flex',
                  gap: 12,
                }}
              >
                <div style={{ width: 40, height: 40, flexShrink: 0, borderRadius: '50%', backgroundColor: cores.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFF' }}>
                  {Icones.estoque}
                </div>
                <div style={{ flex: 1, overflow: 'hidden' }}>
                  <div style={{ fontWeight: 600, color: cores.textMain, fontSize: 14, marginBottom: 3 }}>Assistente de produtos</div>
                  <p style={{ margin: 0, fontSize: 12, color: cores.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Pergunte por código, nome, estoque ou preço</p>
                </div>
              </div>
            )}
            {lista.erro && !isInterno && <p style={{ color: cores.danger, fontSize: 13, padding: 16 }}>{lista.erro}</p>}
            {itens.length === 0 && !lista.carregando && !usuarios.carregando && (
              <p style={{ textAlign: 'center', color: cores.textMuted, marginTop: 40, fontSize: 13 }}>Nenhuma conversa encontrada.</p>
            )}
            {itens.map((item) => {
              const ativo = item.id === selecionadoId;
              const corDestaque = isInterno ? cores.interno : cores.accent;
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelecionadoId(item.id)}
                  onKeyDown={(e) => e.key === 'Enter' && setSelecionadoId(item.id)}
                  style={{
                    padding: '13px 16px',
                    borderBottom: `1px solid ${cores.border}`,
                    borderLeft: ativo ? `3px solid ${corDestaque}` : '3px solid transparent',
                    backgroundColor: ativo ? (temaEscuro ? '#1E293B' : isInterno ? '#F5F3FF' : '#EFF6FF') : 'transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    gap: 12,
                    transition: 'background-color 0.15s',
                  }}
                >
                  <div style={{ width: 40, height: 40, flexShrink: 0, borderRadius: '50%', backgroundColor: ativo ? corDestaque : cores.bgSubtle, display: 'flex', alignItems: 'center', justifyContent: 'center', color: ativo ? '#FFF' : cores.textMain, fontWeight: 700, fontSize: 14 }}>
                    {item.nome.charAt(0)}
                  </div>
                  <div style={{ flex: 1, overflow: 'hidden' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                      <span style={{ fontWeight: ativo ? 600 : 500, color: cores.textMain, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '72%' }}>{item.nome}</span>
                      <span style={{ fontSize: 11, color: cores.textMuted }}>{item.tempo}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <p style={{ margin: 0, fontSize: 12, color: cores.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '82%' }}>{item.texto}</p>
                      {item.naoLidas > 0 && (
                        <span style={{ backgroundColor: corDestaque, color: '#FFF', fontSize: 10, fontWeight: 'bold', minWidth: 18, height: 18, padding: '0 5px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 99 }}>
                          {item.naoLidas}
                        </span>
                      )}
                    </div>
                    {item.detalhe && <div style={{ fontSize: 11, color: cores.textMuted, marginTop: 3 }}>{item.detalhe}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {mostrarChat && (
        <div style={{ flex: 1, display: 'flex', minWidth: 0 }}>
          {comAssistente && assistenteAberto && !selecionadoId ? (
            <AssistenteProdutos aoVoltar={() => setAssistenteAberto(false)} />
          ) : !selecionadoId ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: cores.textMuted, fontSize: 15, backgroundColor: cores.bgScreen }}>
              Selecione uma conversa para iniciar
            </div>
          ) : isInterno ? (
            <ChatInterno
              key={`i${selecionadoId}`}
              colega={(usuarios.dados || []).find((u) => u.id === selecionadoId) || null}
              aoVoltar={() => setSelecionadoId(null)}
              aoLer={naoLidasInternas.recarregar}
            />
          ) : (
            <AreaConversa
              key={`c${selecionadoId}`}
              conversaId={selecionadoId}
              aoVoltar={() => setSelecionadoId(null)}
              aoMudar={(evento) => {
                lista.recarregar();
                if (evento === 'assumiu') setAba('ATIVO'); // mantém a conversa aberta
                if (evento === 'saiu') setSelecionadoId(null);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
