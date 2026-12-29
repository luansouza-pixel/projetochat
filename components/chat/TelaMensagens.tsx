import React, { useEffect, useState } from 'react';
import { formatarHora, useDados } from '../../lib/cliente';
import { Icones } from '../Icones';
import { useSessao } from '../Sessao';
import { useUi } from '../ui';
import { AreaConversa } from './AreaConversa';
import { AssistenteProdutos } from './AssistenteProdutos';
import { ChatInterno } from './ChatInterno';
import { Avatar, SelosConversa } from './Identidade';
import { NaoCadastrados } from './NaoCadastrados';
import type { ConversaLista, UsuarioResumo } from './tipos';

type Aba = 'ATIVO' | 'FILA' | 'INTERNO';

/** Número da aba: cinza sem pendência, cor cheia quando há alguém esperando */
function ContadorAba({ valor, pendente, cor, dica }: { valor: number; pendente: boolean; cor: string; dica: string }) {
  const { cores } = useUi();
  return (
    <span className="fc-num" title={dica} style={{ minWidth: 18, boxSizing: 'border-box', padding: '1px 5px', borderRadius: 6, fontSize: 11, fontWeight: 600, textAlign: 'center', backgroundColor: pendente ? cor : cores.border, color: pendente ? '#FFF' : cores.textMuted }}>
      {valor > 99 ? '99+' : valor}
    </span>
  );
}

/** aoConsultar: abre a consulta rápida (Ctrl + K) */
export function TelaMensagens({ aoConsultar }: { aoConsultar: () => void }) {
  const { cores, isMobile } = useUi();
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

  const urlLista = aba === 'INTERNO' ? null : `/api/conversas?status=${aba}&comBot=1&busca=${encodeURIComponent(buscaAplicada)}`;
  const lista = useDados<{ conversas: ConversaLista[]; contagem: Record<string, number>; naoLidas: number }>(urlLista, 5000);
  const usuarios = useDados<UsuarioResumo[]>(aba === 'INTERNO' ? '/api/usuarios' : null);
  const naoLidasInternas = useDados<Record<string, number>>(pode('interno.usar') ? '/api/interno' : null, 8000);

  // Os números das abas continuam na tela enquanto a lista da outra aba carrega
  const [numeros, setNumeros] = useState({ ativos: 0, fila: 0, naoLidas: 0 });
  const { contagem, naoLidas } = lista.dados ?? {};
  const atuais = contagem ? { ativos: (contagem.ATIVO || 0) + (contagem.BOT || 0), fila: contagem.FILA || 0, naoLidas: naoLidas ?? 0 } : numeros;
  if (atuais.ativos !== numeros.ativos || atuais.fila !== numeros.fila || atuais.naoLidas !== numeros.naoLidas) setNumeros(atuais);
  const totalInternas = Object.values(naoLidasInternas.dados || {}).reduce((a, b) => a + b, 0);

  const trocarAba = (nova: Aba) => {
    setAba(nova);
    setSelecionadoId(null);
  };

  type Item = { id: number; nome: string; empresa?: string | null; texto: string; tempo: string; naoLidas: number; conversa?: ConversaLista };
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
      empresa: c.contato.empresaContato,
      texto: c.ultimaMensagem || '...',
      tempo: formatarHora(c.ultimaMensagemEm),
      naoLidas: c.naoLidas,
      conversa: c,
    }));
  }

  const isInterno = aba === 'INTERNO';
  const comAssistente = !isInterno && pode('produtos.ver');
  const aberto = Boolean(selecionadoId) || (comAssistente && assistenteAberto);
  const mostrarLista = !isMobile || !aberto;
  const mostrarChat = !isMobile || aberto;

  const botaoAba = (nome: Aba, rotulo: string, valor: number, pendente: boolean, cor: string, dica: string) => (
    <button
      type="button"
      aria-pressed={aba === nome}
      onClick={() => trocarAba(nome)}
      style={{ flex: 1, padding: '7px 4px', borderRadius: 6, border: 'none', backgroundColor: aba === nome ? cores.bgPanel : 'transparent', color: aba === nome ? (nome === 'INTERNO' ? cores.interno : cores.accentTexto) : cores.textMuted, fontWeight: 600, fontSize: 12, cursor: 'pointer', boxShadow: aba === nome ? 'var(--sombra-cartao)' : 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
    >
      {rotulo} <ContadorAba valor={valor} pendente={pendente} cor={cor} dica={dica} />
    </button>
  );

  return (
    <div style={{ display: 'flex', height: '100%', backgroundColor: cores.bgScreen, overflow: 'hidden' }}>
      {mostrarLista && (
        <div style={{ width: isMobile ? '100%' : 336, backgroundColor: cores.bgPanel, borderRight: isMobile ? 'none' : `1px solid ${cores.border}`, boxShadow: 'var(--sombra-cartao)', display: 'flex', flexDirection: 'column', flexShrink: 0, zIndex: 1 }}>
          <div style={{ padding: 12, borderBottom: `1px solid ${cores.border}` }}>
            <div role="group" aria-label="Conversas" style={{ display: 'flex', backgroundColor: cores.bgSubtle, borderRadius: 8, padding: 3, marginBottom: 10, gap: 3 }}>
              {botaoAba('ATIVO', 'Ativos', numeros.ativos, numeros.naoLidas > 0, cores.accent, numeros.naoLidas ? `${numeros.naoLidas} com mensagem não lida` : 'Nenhuma mensagem não lida')}
              {botaoAba('FILA', 'Fila', numeros.fila, numeros.fila > 0, cores.pendencia, numeros.fila ? 'Clientes esperando atendimento' : 'Fila vazia')}
              {pode('interno.usar') && botaoAba('INTERNO', 'Interno', totalInternas, totalInternas > 0, cores.internoFundo, totalInternas ? 'Mensagens da equipe não lidas' : 'Nenhuma mensagem não lida')}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', backgroundColor: cores.bgHover, border: `1px solid ${cores.border}`, borderRadius: 8, padding: '8px 12px' }}>
              <span style={{ color: cores.textMuted, marginRight: 8, display: 'flex' }}>{Icones.busca}</span>
              <input
                type="text"
                aria-label={isInterno ? 'Buscar colega' : 'Buscar conversa'}
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder={isInterno ? 'Buscar colega...' : 'Buscar nome, telefone ou protocolo...'}
                style={{ width: '100%', border: 'none', outline: 'none', backgroundColor: 'transparent', color: cores.textMain, fontSize: 13 }}
              />
            </div>
          </div>

          {comAssistente && (
            <div style={{ padding: 12, borderBottom: `1px solid ${cores.border}` }}>
              <div className="fc-assistente" aria-current={assistenteAberto} style={{ display: 'flex', alignItems: 'center', paddingRight: 10 }}>
                <button type="button" onClick={abrirAssistente} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 4px 10px 10px', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer' }}>
                  <span style={{ width: 36, height: 36, flexShrink: 0, borderRadius: 9, backgroundColor: cores.accent, color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{Icones.cuboIa}</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: 13, color: cores.textMain }}>Assistente de produtos</span>
                    <span className="fc-elipse" style={{ display: 'block', fontSize: 12, color: cores.bot }}>IA com estoque e preço do ERP</span>
                  </span>
                </button>
                <button type="button" className="fc-tecla" onClick={aoConsultar} title="Consulta rápida: código, nome ou saldo" aria-label="Abrir consulta rápida de produtos" style={{ cursor: 'pointer' }}>
                  {isMobile ? 'Buscar' : 'Ctrl K'}
                </button>
              </div>
            </div>
          )}

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {!isInterno && pode('acesso.autorizados') && (
              <NaoCadastrados
                aoCadastrar={({ conversaId, status }) => {
                  setAba(status === 'FILA' ? 'FILA' : 'ATIVO');
                  setSelecionadoId(conversaId);
                  lista.recarregar();
                }}
              />
            )}
            {lista.erro && !isInterno && <p style={{ color: cores.danger, fontSize: 13, padding: 16 }}>{lista.erro}</p>}
            {itens.length === 0 && !lista.carregando && !usuarios.carregando && !lista.erro && (
              <p style={{ textAlign: 'center', color: cores.textMuted, marginTop: 40, fontSize: 13 }}>
                {busca ? 'Nada encontrado para esta busca.' : aba === 'FILA' ? 'Nenhum cliente esperando.' : isInterno ? 'Nenhum colega cadastrado.' : 'Nenhuma conversa em andamento.'}
              </p>
            )}
            {itens.map((item) => {
              const ativo = item.id === selecionadoId;
              const corDestaque = isInterno ? cores.internoFundo : cores.accent;
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  aria-current={ativo}
                  className="fc-linha"
                  onClick={() => setSelecionadoId(item.id)}
                  onKeyDown={(e) => e.key === 'Enter' && setSelecionadoId(item.id)}
                  style={{ padding: '11px 14px', borderBottom: `1px solid ${cores.border}`, boxShadow: ativo ? `inset 3px 0 0 ${corDestaque}` : 'none', cursor: 'pointer', display: 'flex', gap: 12 }}
                >
                  <Avatar nome={item.nome} whatsapp={!isInterno} interno={isInterno} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                      <span className="fc-elipse" style={{ fontWeight: 600, color: cores.textMain, fontSize: 14 }}>
                        {item.nome}
                        {item.empresa && <span style={{ fontWeight: 400, fontSize: 12, color: cores.textMuted }}> · {item.empresa}</span>}
                      </span>
                      <span className="fc-num" style={{ fontSize: 11, color: item.naoLidas ? cores.accentTexto : cores.textMuted, fontWeight: item.naoLidas ? 600 : 400, flexShrink: 0 }}>{item.tempo}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 2 }}>
                      <p className="fc-elipse" style={{ margin: 0, fontSize: 12, color: item.naoLidas ? cores.textMain : cores.textMuted, fontWeight: item.naoLidas ? 500 : 400 }}>{item.texto}</p>
                      {item.naoLidas > 0 && (
                        <span className="fc-num" aria-label={`${item.naoLidas} não lidas`} style={{ backgroundColor: corDestaque, color: '#FFF', fontSize: 11, fontWeight: 600, minWidth: 18, height: 18, boxSizing: 'border-box', padding: '0 5px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 99, flexShrink: 0 }}>
                          {item.naoLidas}
                        </span>
                      )}
                    </div>
                    {item.conversa && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5, marginTop: 6 }}>
                        <SelosConversa conversa={item.conversa} meuId={sessao.usuario.id} />
                        {item.conversa.departamento && <span className="fc-elipse" style={{ fontSize: 11, color: cores.textMuted, maxWidth: 110 }}>{item.conversa.departamento.nome}</span>}
                      </div>
                    )}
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
