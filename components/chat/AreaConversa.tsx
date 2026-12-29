import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, copiarTexto, formatarHora, formatarTelefone, useDados } from '../../lib/cliente';
import type { RespostaRapida } from '../../lib/respostasRapidas';
import { ConsultaProdutos } from '../ConsultaProdutos';
import { Icones } from '../Icones';
import { NovoOrcamento } from '../orcamento/NovoOrcamento';
import { useSessao } from '../Sessao';
import { Botao, useUi } from '../ui';
import { Compositor, type ControleCompositor } from './Compositor';
import { ConteudoMensagem } from './ConteudoMensagem';
import { Avatar, rotuloHumano, SelosConversa } from './Identidade';
import { ModalOrcamentosCliente } from './ModalOrcamentosCliente';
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

/** Bot | Pessoa: mostra quem atende e troca com um clique */
function ControleBot({ status, atendente, podePausar, podeRetomar, ocupado, aoPausar, aoRetomar }: {
  status: 'BOT' | 'ATIVO';
  atendente: string;
  podePausar: boolean;
  podeRetomar: boolean;
  ocupado: boolean;
  aoPausar: () => void;
  aoRetomar: () => void;
}) {
  const { cores } = useUi();
  const noBot = status === 'BOT';
  const parte = (ativa: boolean): React.CSSProperties => ({ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 6, border: 'none', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', backgroundColor: ativa ? cores.accent : 'transparent', color: ativa ? '#FFF' : cores.textMain });
  const troca = { ...parte(false), cursor: ocupado ? 'wait' : 'pointer' };
  return (
    <div role="group" aria-label="Quem atende esta conversa" style={{ display: 'inline-flex', backgroundColor: cores.bgSubtle, border: `1px solid ${cores.border}`, borderRadius: 8, padding: 2 }}>
      {noBot ? (
        <>
          <span style={parte(true)}>{Icones.robo} Bot atendendo</span>
          {podePausar && <button type="button" onClick={aoPausar} disabled={ocupado} style={troca} title="O bot para de responder e a conversa passa para você">{Icones.pausar} Pausar bot</button>}
        </>
      ) : (
        <>
          {podeRetomar && <button type="button" onClick={aoRetomar} disabled={ocupado} style={troca} title="O bot volta a responder e recomeça do início na próxima mensagem do cliente">{Icones.retomar} Retomar bot</button>}
          <span style={parte(true)}>{Icones.humano} {atendente}</span>
        </>
      )}
    </div>
  );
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
  const [modoNota, setModoNota] = useState(false);
  const [mostrarResumo, setMostrarResumo] = useState(() => !isMobile && window.innerWidth >= 1600);
  const [modal, setModal] = useState<'historico' | 'transferir' | 'finalizar' | 'produto' | 'orcamento' | 'novo-orcamento' | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const respostas = useDados<RespostaRapida[]>(pode('atendimento.responder') ? '/api/respostas-rapidas' : null);
  const controle = useRef<ControleCompositor>(null);
  const fecharModal = useCallback(() => setModal(null), []);
  const fimRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);

  // Abre direto na última mensagem; as que chegam depois rolam com suavidade.
  // As mensagens podem chegar antes dos dados da conversa, quando a área ainda não está na tela.
  const abriu = useRef(false);
  const conversaCarregada = !!conversa.dados;
  useEffect(() => {
    if (!fimRef.current || !mensagens.length) return;
    fimRef.current.scrollIntoView({ behavior: abriu.current ? 'smooth' : 'auto' });
    abriu.current = true;
  }, [mensagens.length, conversaCarregada]);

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

  const acao = async (corpo: Record<string, unknown>, evento: 'assumiu' | 'saiu' | 'atualizou', sucesso: string) => {
    setOcupado(true);
    try {
      await api(`/api/conversas/${conversaId}`, { metodo: 'PATCH', corpo });
      avisar(sucesso, 'ok');
      setModal(null);
      aoMudar(evento);
      conversa.recarregar();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };
  const assumir = () => acao({ acao: 'assumir' }, 'assumiu', c.status === 'BOT' ? 'Bot pausado. A conversa está com você.' : 'Atendimento assumido.');
  const copiarProtocolo = async () => ((await copiarTexto(c.protocolo)) ? avisar('Protocolo copiado.', 'ok') : avisar('Não foi possível copiar.'));

  /** Envia texto, arquivo ou localização; erros sobem para o compositor, que mostra o aviso */
  const enviar = async (corpo: Record<string, unknown>) => {
    const nova = await api<MensagemChat>(`/api/conversas/${conversaId}/mensagens`, { corpo });
    mesclar([nova]);
    setModoNota(false);
    return true;
  };

  const botaoTopo: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, height: 34, boxSizing: 'border-box', padding: '0 11px', borderRadius: 8, border: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, color: cores.textMain, fontSize: 13, fontWeight: 600, cursor: 'pointer' };
  const botaoRapido: React.CSSProperties = { ...botaoTopo, height: 28, padding: '0 10px', fontSize: 12 };
  const podeMover = c.status !== 'FINALIZADO' && podeGerir && pode('atendimento.responder');
  // No celular ficam na segunda linha, para não espremer o nome do cliente (o histórico também está no resumo)
  const botoesAcao = (
    <>
      {!isMobile && <button type="button" className="fc-botao" onClick={() => setModal('historico')} title="Histórico do cliente" aria-label="Histórico do cliente" style={botaoTopo}>{Icones.historico}</button>}
      {podeMover && <button type="button" className="fc-botao" aria-label="Transferir" onClick={() => setModal('transferir')} style={botaoTopo}>{Icones.transferir} {!isMobile && 'Transferir'}</button>}
      {podeMover && c.status === 'ATIVO' && <button type="button" className="fc-botao" aria-label="Finalizar" onClick={() => setModal('finalizar')} style={{ ...botaoTopo, color: cores.success }}>{Icones.check} {!isMobile && 'Finalizar'}</button>}
    </>
  );

  return (
    <>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: cores.bgScreen, minWidth: 0 }}>
        {/* CABEÇALHO */}
        <div style={{ padding: isMobile ? '10px 12px' : '12px 20px', borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, boxShadow: 'var(--sombra-cartao)', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 10, zIndex: 1 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 230px' }}>
              {isMobile && (
                <button type="button" aria-label="Voltar" onClick={aoVoltar} style={{ background: 'none', border: 'none', color: cores.accentTexto, cursor: 'pointer', display: 'flex', padding: 4 }}>
                  {Icones.voltar}
                </button>
              )}
              <Avatar nome={c.contato.nome} whatsapp />
              <div style={{ minWidth: 0 }}>
                <div className="fc-elipse" style={{ fontWeight: 700, color: cores.textMain, fontSize: 16 }}>
                  {c.contato.nome}
                </div>
                {c.contato.empresaContato && <div className="fc-elipse" style={{ fontSize: 13, color: cores.textMuted }}>{c.contato.empresaContato}</div>}
                <div className="fc-num" style={{ display: 'flex', flexWrap: 'wrap', gap: '0 10px', fontSize: 12, color: cores.textMuted, alignItems: 'center' }}>
                  <span style={{ whiteSpace: 'nowrap' }}>{formatarTelefone(c.contato.telefone)}</span>
                  <button type="button" onClick={copiarProtocolo} title="Copiar protocolo" aria-label={`Copiar protocolo ${c.protocolo}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', padding: '2px 0', fontSize: 12, fontWeight: 500, color: cores.accentTexto, cursor: 'pointer', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {c.protocolo} {Icones.copiar}
                  </button>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {!isMobile && botoesAcao}
              <button type="button" className="fc-botao" onClick={() => setMostrarResumo(!mostrarResumo)} title="Resumo do cliente" aria-label="Resumo do cliente" aria-pressed={mostrarResumo} style={{ ...botaoTopo, padding: '0 8px', backgroundColor: mostrarResumo ? cores.bgSelecionado : cores.bgPanel, color: mostrarResumo ? cores.accentTexto : cores.textMuted }}>
                {Icones.info}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {(c.status === 'BOT' || c.status === 'ATIVO') && (
              <ControleBot
                status={c.status}
                atendente={rotuloHumano(c.operador, sessao.usuario.id)}
                ocupado={ocupado}
                podePausar={pode('atendimento.responder')}
                podeRetomar={c.podeRetomarBot && podeGerir && pode('atendimento.responder')}
                aoPausar={assumir}
                aoRetomar={() => acao({ acao: 'devolver_bot' }, 'atualizou', 'Bot retomado. Ele responde a partir da próxima mensagem do cliente.')}
              />
            )}
            <SelosConversa conversa={c} meuId={sessao.usuario.id} semAtendente />
            {isMobile && botoesAcao}
            {c.departamento && <span style={{ fontSize: 12, color: cores.textMuted }}>{c.departamento.nome}</span>}
          </div>
        </div>

        {/* MENSAGENS */}
        <div ref={areaRef} style={{ flex: 1, overflowY: 'auto', padding: isMobile ? 16 : 24 }}>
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
            const autor = msg.autor?.nome || (msg.origem === 'CONTATO' ? c.contato.nome : automatica ? 'Bot' : 'Atendente');
            let fundo = minha ? cores.bgChatUsuario : cores.bgChatContato;
            if (automatica) fundo = cores.bgChatBot;
            if (msg.interna) fundo = cores.bgNota;
            const corTexto = minha && !msg.interna && !automatica ? '#FFF' : cores.textMain;

            return (
              <div key={msg.id} style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', alignItems: minha ? 'flex-end' : 'flex-start' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: automatica ? cores.bot : cores.textMuted, marginBottom: 4, padding: '0 4px', fontWeight: 600 }}>
                  {automatica && Icones.robo}
                  {msg.interna ? `Nota interna · ${autor}` : autor}
                </span>
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: 12,
                    borderTopRightRadius: minha ? 4 : 12,
                    borderTopLeftRadius: minha ? 12 : 4,
                    backgroundColor: fundo,
                    color: corTexto,
                    maxWidth: isMobile ? '86%' : '70%',
                    lineHeight: 1.5,
                    fontSize: 14,
                    wordBreak: 'break-word',
                    border: `1px solid ${automatica ? cores.bordaChatBot : minha && !msg.interna ? cores.bgChatUsuario : cores.border}`,
                    boxShadow: 'var(--sombra-cartao)',
                  }}
                >
                  <ConteudoMensagem mensagem={msg} corTexto={corTexto} />
                </div>
                <span className="fc-num" style={{ fontSize: 11, color: msg.status === 'ERRO' ? cores.danger : cores.textMuted, marginTop: 3, padding: '0 4px', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span>{formatarHora(msg.criadoEm)}</span>
                  {minha && !msg.interna && (msg.status === 'PENDENTE' || msg.status === 'ENVIANDO') && <span title="Aguardando envio pelo provedor">{Icones.relogio}</span>}
                  {minha && !msg.interna && msg.status === 'LIDA' && '✓✓'}
                  {minha && !msg.interna && (msg.status === 'ENVIADA' || msg.status === 'ENTREGUE') && '✓'}
                  {msg.status === 'ERRO' && <span>Falha: {msg.erro || 'não enviada'}</span>}
                </span>
              </div>
            );
          })}
          <div ref={fimRef} />
        </div>

        {/* CAMPO DE ENVIO */}
        <div style={{ padding: isMobile ? '10px 12px' : '14px 20px', backgroundColor: cores.bgPanel, borderTop: `1px solid ${cores.border}` }}>
          {c.status === 'FINALIZADO' ? (
            <p style={{ margin: 0, textAlign: 'center', color: cores.textMuted, fontSize: 13 }}>Atendimento finalizado.</p>
          ) : c.status !== 'ATIVO' ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13, color: cores.textMuted }}>{c.status === 'BOT' ? 'O bot está respondendo este cliente.' : 'Cliente esperando atendimento.'}</span>
              {pode('atendimento.responder') ? (
                <Botao onClick={assumir} disabled={ocupado}>{c.status === 'BOT' ? 'Pausar bot e assumir' : 'Assumir atendimento'}</Botao>
              ) : (
                <span style={{ color: cores.textMuted, fontSize: 13 }}>Seu perfil não permite assumir atendimentos.</span>
              )}
            </div>
          ) : podeResponder || pode('atendimento.responder') ? (
            <Compositor
              cor={modoNota ? cores.pendencia : cores.accent}
              controle={controle}
              respostas={respostas.dados ?? undefined}
              barra={
                podeResponder && !modoNota ? (
                  <>
                    {pode('produtos.ver') && <button type="button" className="fc-botao" onClick={() => setModal('produto')} style={botaoRapido}>{Icones.cubo} Produto</button>}
                    {pode('orcamentos.ver') && <button type="button" className="fc-botao" onClick={() => setModal('novo-orcamento')} style={botaoRapido}>{Icones.documentoPequeno} Criar orçamento</button>}
                    {pode('orcamentos.ver') && <button type="button" className="fc-botao" onClick={() => setModal('orcamento')} style={botaoRapido}>{Icones.documentoPequeno} Orçamentos</button>}
                    <button type="button" className="fc-botao" onMouseDown={(e) => e.preventDefault()} onClick={() => controle.current?.abrirRespostas()} style={botaoRapido}>{Icones.raio} Respostas <span style={{ color: cores.textMuted }}>/</span></button>
                  </>
                ) : undefined
              }
              areaRef={areaRef}
              somenteTexto={modoNota}
              desativado={!podeResponder && !modoNota}
              placeholder={
                modoNota ? 'Nota interna (só a equipe vê)...' : podeResponder ? 'Mensagem' : `Conversa com ${c.operador?.nome || 'outro operador'} — use nota interna`
              }
              estiloCampo={modoNota ? { border: `1px solid ${cores.warning}`, backgroundColor: cores.bgNota } : undefined}
              antes={
                <button
                  type="button"
                  title={modoNota ? 'Escrevendo nota interna (não vai ao cliente)' : 'Escrever nota interna'}
                  aria-pressed={modoNota}
                  onClick={() => setModoNota(!modoNota)}
                  style={{ background: modoNota ? cores.warning + '33' : 'none', border: 'none', borderRadius: 8, cursor: 'pointer', color: modoNota ? cores.warning : cores.textMuted, padding: 10, display: 'flex' }}
                >
                  {Icones.nota}
                </button>
              }
              aoEnviarTexto={(texto) => enviar({ texto, interna: modoNota })}
              aoEnviarArquivo={(arquivo, legenda) => enviar({ arquivoId: arquivo.id, ...(legenda ? { texto: legenda } : {}) })}
              aoEnviarLocalizacao={(localizacao) => enviar({ localizacao })}
            />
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

      {modal === 'produto' && <ConsultaProdutos conversaId={conversaId} aoInserir={(texto, foto) => controle.current?.inserir(texto, foto)} aoFechar={fecharModal} />}
      {modal === 'orcamento' && <ModalOrcamentosCliente conversaId={conversaId} aoFechar={fecharModal} aoCriar={() => setModal('novo-orcamento')} aoEnviar={() => aoMudar('atualizou')} />}
      {modal === 'novo-orcamento' && (
        <div role="dialog" aria-modal="true" aria-label="Novo orçamento" style={{ position: 'fixed', inset: 0, zIndex: 900, backgroundColor: cores.bgScreen, padding: isMobile ? 10 : 20, boxSizing: 'border-box' }}>
          <NovoOrcamento conversaId={conversaId} aoFechar={fecharModal} aoEnviar={() => aoMudar('atualizou')} />
        </div>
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
