import React, { useEffect, useRef, useState } from 'react';
import { api, formatarHora, useDados } from '../../lib/cliente';
import { Icones } from '../Icones';
import { useSessao } from '../Sessao';
import { Botao, useUi } from '../ui';
import { ModalFinalizar, ModalHistorico, ModalTransferir } from './ModaisChat';
import { ResumoCliente } from './ResumoCliente';
import type { ConversaDetalhe, MensagemChat } from './tipos';

/** Status de mensagem enviada que ainda pode mudar (até virar lida ou erro) */
const STATUS_EM_ANDAMENTO = new Set<MensagemChat['status']>(['PENDENTE', 'ENVIANDO', 'ENVIADA', 'ENTREGUE']);

/**
 * Mensagens da conversa com polling incremental (?depois=ultimoId) que também acompanha o status
 * das enviadas ainda em andamento (?acompanhar=ids): relógio → ✓ → ✓✓ ou o erro com o motivo.
 * O componente pai usa key={conversaId}, então trocar de conversa remonta e zera o estado.
 */
function useMensagens(conversaId: number) {
  const [mensagens, setMensagens] = useState<MensagemChat[]>([]);
  const ultimoId = useRef(0);
  const naTela = useRef<MensagemChat[]>([]);

  useEffect(() => {
    naTela.current = mensagens;
  }, [mensagens]);

  // Novas entram no fim; as que já estão na tela são trocadas pela versão atual (status de entrega)
  const mesclar = (recebidas: MensagemChat[]) => {
    if (!recebidas.length) return;
    ultimoId.current = Math.max(ultimoId.current, ...recebidas.map((m) => m.id));
    setMensagens((atuais) => {
      const porId = new Map(recebidas.map((m) => [m.id, m]));
      const existentes = new Set(atuais.map((m) => m.id));
      return [...atuais.map((m) => porId.get(m.id) ?? m), ...recebidas.filter((m) => !existentes.has(m.id))];
    });
  };

  useEffect(() => {
    let ativo = true;
    const carregar = async () => {
      const params = new URLSearchParams();
      if (ultimoId.current) {
        params.set('depois', String(ultimoId.current));
        const acompanhar = naTela.current
          .filter((m) => m.direcao === 'SAIDA' && !m.interna && STATUS_EM_ANDAMENTO.has(m.status))
          .slice(-50)
          .map((m) => m.id);
        if (acompanhar.length) params.set('acompanhar', acompanhar.join(','));
      }
      const consulta = params.toString();
      const recebidas = await api<MensagemChat[]>(`/api/conversas/${conversaId}/mensagens${consulta ? `?${consulta}` : ''}`).catch(() => []);
      if (ativo) mesclar(recebidas);
    };
    carregar();
    const timer = setInterval(carregar, 3000);
    return () => {
      ativo = false;
      clearInterval(timer);
    };
  }, [conversaId]);

  return { mensagens, mesclar };
}

export function AreaConversa({ conversaId, aoVoltar, aoMudar }: {
  conversaId: number;
  aoVoltar: () => void;
  aoMudar: (evento: 'assumiu' | 'saiu' | 'atualizou') => void;
}) {
  const { cores, isMobile, avisar } = useUi();
  const { sessao, pode } = useSessao();
  const conversa = useDados<ConversaDetalhe>(`/api/conversas/${conversaId}`, 10000);
  const { mensagens, mesclar } = useMensagens(conversaId);
  const [texto, setTexto] = useState('');
  const [modoNota, setModoNota] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [mostrarResumo, setMostrarResumo] = useState(!isMobile);
  const [modal, setModal] = useState<'historico' | 'transferir' | 'finalizar' | null>(null);
  const fimRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mensagens.length]);

  // marca como lida ao abrir
  const naoLidas = conversa.dados?.naoLidas || 0;
  useEffect(() => {
    if (naoLidas > 0) api(`/api/conversas/${conversaId}`, { metodo: 'PATCH', corpo: { acao: 'lida' } }).catch(() => undefined);
  }, [conversaId, naoLidas]);

  const c = conversa.dados;
  if (!c) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: conversa.erro ? cores.danger : cores.textMuted, backgroundColor: cores.bgScreen }}>
        {conversa.erro || 'Carregando conversa...'}
      </div>
    );
  }

  const souDono = c.operador?.id === sessao.usuario.id;
  const podeGerir = souDono || pode('atendimento.transferir');
  const podeResponder = c.status === 'ATIVO' && pode('atendimento.responder') && podeGerir;
  const isFila = c.status === 'FILA' || c.status === 'BOT';

  const acao = async (corpo: Record<string, unknown>, evento: 'assumiu' | 'saiu', sucesso: string) => {
    try {
      await api(`/api/conversas/${conversaId}`, { metodo: 'PATCH', corpo });
      avisar(sucesso, 'ok');
      setModal(null);
      aoMudar(evento);
      conversa.recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const enviar = async () => {
    const conteudo = texto.trim();
    if (!conteudo || enviando) return;
    setEnviando(true);
    try {
      const nova = await api<MensagemChat>(`/api/conversas/${conversaId}/mensagens`, { corpo: { texto: conteudo, interna: modoNota } });
      mesclar([nova]);
      setTexto('');
      setModoNota(false);
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  const botaoTopo: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover, color: cores.textMain, fontSize: 13, fontWeight: 600, cursor: 'pointer' };

  return (
    <>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: cores.bgScreen, minWidth: 0 }}>
        {/* CABEÇALHO */}
        <div style={{ minHeight: 60, padding: isMobile ? '0 12px' : '0 20px', borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {isMobile && (
              <button type="button" aria-label="Voltar" onClick={aoVoltar} style={{ background: 'none', border: 'none', color: cores.accent, cursor: 'pointer', display: 'flex', padding: 4 }}>
                {Icones.voltar}
              </button>
            )}
            <div style={{ width: 9, height: 9, borderRadius: '50%', flexShrink: 0, backgroundColor: isFila ? cores.warning : cores.success }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, color: cores.textMain, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.contato.nome}</div>
              <div style={{ fontSize: 11, color: cores.textMuted }}>
                {c.protocolo}
                {c.departamento && ` • ${c.departamento.nome}`}
                {c.operador && !souDono && ` • com ${c.operador.nome}`}
              </div>
            </div>
            {isFila && <span style={{ padding: '2px 8px', backgroundColor: cores.warning + '22', color: cores.warning, borderRadius: 6, fontSize: 11, fontWeight: 700 }}>NA FILA</span>}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" onClick={() => setModal('historico')} style={botaoTopo}>{Icones.historico} {!isMobile && 'Histórico'}</button>
            {c.status === 'ATIVO' && podeGerir && pode('atendimento.responder') && (
              <>
                <button type="button" onClick={() => setModal('transferir')} style={botaoTopo}>{Icones.transferir} {!isMobile && 'Transferir'}</button>
                <button type="button" onClick={() => setModal('finalizar')} style={{ ...botaoTopo, color: cores.success, borderColor: cores.success + '66' }}>{Icones.check} {!isMobile && 'Finalizar'}</button>
              </>
            )}
            <button
              type="button"
              onClick={() => setMostrarResumo(!mostrarResumo)}
              title="Resumo do cliente"
              aria-label="Resumo do cliente"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 8, border: `1px solid ${mostrarResumo ? cores.accent : cores.border}`, backgroundColor: mostrarResumo ? cores.accent + '15' : cores.bgHover, color: mostrarResumo ? cores.accent : cores.textMuted, cursor: 'pointer' }}
            >
              {Icones.info}
            </button>
          </div>
        </div>

        {/* MENSAGENS */}
        <div style={{ flex: 1, overflowY: 'auto', padding: isMobile ? 16 : 24 }}>
          {mensagens.map((msg) => {
            if (msg.origem === 'SISTEMA') {
              return (
                <div key={msg.id} style={{ textAlign: 'center', margin: '10px 0 16px' }}>
                  <span style={{ fontSize: 11, color: cores.textMuted, backgroundColor: cores.bgSubtle, padding: '4px 10px', borderRadius: 99 }}>
                    {msg.texto} • {formatarHora(msg.criadoEm)}
                  </span>
                </div>
              );
            }
            const minha = msg.direcao === 'SAIDA';
            const automatica = msg.origem === 'BOT' || msg.origem === 'IA';
            const autor = msg.autor?.nome || (msg.origem === 'CONTATO' ? c.contato.nome : msg.origem === 'IA' ? 'Agente IA' : 'Fluxo Bot');
            let fundo = minha ? cores.bgChatUsuario : cores.bgChatContato;
            if (automatica) fundo = cores.bgChatBot;
            if (msg.interna) fundo = cores.bgNota;
            const corTexto = minha && !msg.interna && !automatica ? '#FFF' : cores.textMain;

            return (
              <div key={msg.id} style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', alignItems: minha ? 'flex-end' : 'flex-start' }}>
                <span style={{ fontSize: 11, color: cores.textMuted, marginBottom: 4, padding: '0 4px', fontWeight: 600 }}>
                  {msg.interna ? `📝 Nota interna • ${autor}` : autor}
                </span>
                <div style={{ padding: '11px 15px', borderRadius: 14, backgroundColor: fundo, color: corTexto, maxWidth: isMobile ? '86%' : '68%', lineHeight: 1.5, fontSize: 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word', border: minha && !msg.interna ? 'none' : `1px solid ${cores.border}` }}>
                  {msg.texto}
                </div>
                <span style={{ fontSize: 10, color: msg.status === 'ERRO' ? cores.danger : cores.textMuted, marginTop: 3, padding: '0 4px', display: 'flex', alignItems: 'center', gap: 4 }}>
                  {formatarHora(msg.criadoEm)}
                  {minha && !msg.interna && (msg.status === 'PENDENTE' || msg.status === 'ENVIANDO') && <span title="Aguardando envio pelo provedor">{Icones.relogio}</span>}
                  {minha && !msg.interna && msg.status === 'LIDA' && '✓✓'}
                  {minha && !msg.interna && (msg.status === 'ENVIADA' || msg.status === 'ENTREGUE') && '✓'}
                  {msg.status === 'ERRO' && `Falha: ${msg.erro || 'não enviada'}`}
                </span>
              </div>
            );
          })}
          <div ref={fimRef} />
        </div>

        {/* CAMPO DE ENVIO */}
        <div style={{ padding: isMobile ? '10px 12px' : '14px 20px', backgroundColor: cores.bgPanel, borderTop: `1px solid ${cores.border}` }}>
          {isFila ? (
            pode('atendimento.responder') ? (
              <Botao variante="sucesso" onClick={() => acao({ acao: 'assumir' }, 'assumiu', 'Atendimento assumido.')} style={{ width: '100%', padding: 13, fontSize: 14, borderRadius: 10 }}>
                Assumir Atendimento
              </Botao>
            ) : (
              <p style={{ margin: 0, textAlign: 'center', color: cores.textMuted, fontSize: 13 }}>Seu perfil não permite assumir atendimentos.</p>
            )
          ) : podeResponder || pode('atendimento.responder') ? (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <button
                type="button"
                title={modoNota ? 'Escrevendo nota interna (não vai ao cliente)' : 'Escrever nota interna'}
                aria-pressed={modoNota}
                onClick={() => setModoNota(!modoNota)}
                style={{ background: modoNota ? cores.warning + '33' : 'none', border: 'none', borderRadius: 8, cursor: 'pointer', color: modoNota ? cores.warning : cores.textMuted, padding: 6, display: 'flex' }}
              >
                {Icones.nota}
              </button>
              <input
                type="text"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && enviar()}
                disabled={!podeResponder && !modoNota}
                placeholder={
                  modoNota ? 'Nota interna (só a equipe vê)...' : podeResponder ? 'Digite sua mensagem...' : `Conversa com ${c.operador?.nome || 'outro operador'} — use nota interna`
                }
                style={{ flex: 1, padding: '12px 16px', borderRadius: 24, border: `1px solid ${modoNota ? cores.warning : cores.border}`, fontSize: 14, outline: 'none', backgroundColor: modoNota ? cores.bgNota : cores.bgHover, color: cores.textMain }}
              />
              <button
                type="button"
                aria-label="Enviar"
                onClick={enviar}
                disabled={enviando || (!podeResponder && !modoNota)}
                style={{ width: 42, height: 42, flexShrink: 0, backgroundColor: modoNota ? cores.warning : cores.accent, color: '#FFF', border: 'none', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: enviando ? 0.6 : 1 }}
              >
                {Icones.enviar}
              </button>
            </div>
          ) : (
            <p style={{ margin: 0, textAlign: 'center', color: cores.textMuted, fontSize: 13 }}>Somente leitura.</p>
          )}
        </div>
      </div>

      {mostrarResumo && (
        <ResumoCliente
          conversa={c}
          aoFechar={() => setMostrarResumo(false)}
          aoAbrirHistorico={() => setModal('historico')}
          aoSalvar={conversa.recarregar}
        />
      )}

      {modal === 'historico' && <ModalHistorico contatoId={c.contato.id} titulo={`${c.contato.nome} • ${c.contato.telefone}`} aoFechar={() => setModal(null)} />}
      {modal === 'transferir' && (
        <ModalTransferir aoFechar={() => setModal(null)} aoConfirmar={(destino) => acao({ acao: 'transferir', ...destino }, 'saiu', 'Conversa transferida.')} />
      )}
      {modal === 'finalizar' && (
        <ModalFinalizar aoFechar={() => setModal(null)} aoConfirmar={(resumo) => acao({ acao: 'finalizar', resumo }, 'saiu', 'Atendimento finalizado.')} />
      )}
    </>
  );
}
