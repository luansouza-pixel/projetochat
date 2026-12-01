import React, { useEffect, useState } from 'react';
import { processarFluxo, etapasPadrao } from '../lib/fluxoEngine';

export default function FutureChat() {
  // ==========================================
  // RESPONSIVIDADE E CONTROLES DE LAYOUT
  // ==========================================
  const [isMobile, setIsMobile] = useState(false);
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);
  const [menuRecolhido, setMenuRecolhido] = useState(false);
  const [mostrarResumoCliente, setMostrarResumoCliente] = useState(true);
  const [modalHistoricoAberto, setModalHistoricoAberto] = useState(false);
  const [filtroDataHistorico, setFiltroDataHistorico] = useState('');

  useEffect(() => {
    const verificarTela = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);
      if (mobile) {
        setMostrarResumoCliente(false);
      } else {
        setMenuMobileAberto(false);
      }
    };
    verificarTela();
    window.addEventListener('resize', verificarTela);
    return () => window.removeEventListener('resize', verificarTela);
  }, []);

  // ==========================================
  // TEMA E CORES (LIMPO - BRANCO E AZUL)
  // ==========================================
  const [temaEscuro, setTemaEscuro] = useState(false);

  const cores = {
    bgScreen: temaEscuro ? '#0B0B0D' : '#F4F6F9',
    bgPanel: temaEscuro ? '#16161A' : '#FFFFFF',
    bgHover: temaEscuro ? '#222228' : '#F8FAFC',
    bgSubtle: temaEscuro ? '#1E1E24' : '#F1F5F9',
    textMain: temaEscuro ? '#F2F2F7' : '#0F172A',
    textMuted: temaEscuro ? '#94A3B8' : '#64748B',
    border: temaEscuro ? '#2A2A32' : '#E2E8F0',
    accent: '#007AFF',
    danger: '#FF453A',
    success: '#22C55E',
    warning: '#F59E0B',
    bgChatUsuario: '#007AFF',
    bgChatBot: temaEscuro ? '#1E293B' : '#EFF6FF',
    bgChatContato: temaEscuro ? '#222228' : '#F1F5F9',
    interno: '#9333EA',
  };

  // ==========================================
  // ÍCONES SVG
  // ==========================================
  const Icones = {
    supervisao: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>,
    mensagens: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>,
    relatorios: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>,
    config: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>,
    anexo: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg>,
    enviar: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>,
    lua: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>,
    sol: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" /></svg>,
    busca: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>,
    menu: <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="18" x2="21" y2="18" /></svg>,
    fechar: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>,
    voltar: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>,
    recolher: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>,
    expandir: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>,
    historico: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>,
    info: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>,
  };

  // ==========================================
  // ESTADOS DE NAVEGAÇÃO E DADOS
  // ==========================================
  const [operador, setOperador] = useState<any>(null);
  const [carregando, setCarregando] = useState(true);
  const [abaAtiva, setAbaAtiva] = useState('mensagens');
  const [abaConfig, setAbaConfig] = useState('empresas');
  const [abaChatSidebar, setAbaChatSidebar] = useState('ativos');
  const [buscaConversa, setBuscaConversa] = useState('');

  const [empresas, setEmpresas] = useState<any[]>([]);
  const [carregandoEmpresas, setCarregandoEmpresas] = useState(true);

  const [usuarios, setUsuarios] = useState([
    { id: 101, nome: 'Luan Souza', email: 'luan@techcorp.com', empresa: 'TechCorp Soluções', status: 'Ativo' },
    { id: 102, nome: 'Ana Clara', email: 'ana@techcorp.com', empresa: 'TechCorp Soluções', status: 'Ativo' },
    { id: 103, nome: 'Carlos TI', email: 'ti@techcorp.com', empresa: 'TechCorp Soluções', status: 'Inativo' },
  ]);

  const [contatos, setContatos] = useState([
    { id: 1, nome: 'Carlos Silva', empresa: 'Silva Comércio Ltda', email: 'carlos@silvacomercio.com.br', tag: 'Vendas', notas: 'Interessado no plano anual com 5 operadores.', texto: 'Gostaria de saber o valor do plano Pro.', tempo: '09:40', statusAtendimento: 'ativo', telefone: '+55 11 99999-9999', unread: 2 },
    { id: 2, nome: 'Fernanda Lima', empresa: 'Clínica Vida', email: 'fernanda@clinicavida.com', tag: 'Suporte', notas: 'Usa integração com agenda.', texto: 'Obrigado pela ajuda com o sistema!', tempo: '09:35', statusAtendimento: 'ativo', telefone: '+55 11 98888-8888', unread: 0 },
    { id: 3, nome: 'Suporte TI XYZ', empresa: 'XYZ Logística', email: 'ti@xyzlog.com.br', tag: 'Urgente', notas: 'Cliente Enterprise - SLA 5 min.', texto: 'O servidor está apresentando lentidão?', tempo: '09:30', statusAtendimento: 'ativo', telefone: '+55 21 97777-7777', unread: 4 },
    { id: 4, nome: 'Ana Beatriz', empresa: 'Studio AB', email: 'ana@studioab.com', tag: 'Financeiro', notas: 'Vencimento todo dia 10.', texto: 'Pode me enviar a segunda via do boleto?', tempo: '09:15', statusAtendimento: 'ativo', telefone: '+55 31 96666-6666', unread: 1 },
    { id: 5, nome: 'Marcos Paulo', empresa: 'MP Distribuidora', email: 'marcos@mpdist.com', tag: 'Financeiro', notas: 'Pagamento via PIX.', texto: 'Já realizei o pagamento via PIX.', tempo: '09:10', statusAtendimento: 'ativo', telefone: '+55 41 95555-5555', unread: 0 },
    { id: 6, nome: 'Assistente IA (Teste)', empresa: 'FutureChat AI', email: 'ia@futurechat.com', tag: 'Bot', notas: 'Fluxo de 4 etapas + Agente Gemini.', texto: 'Envie "Oi" para iniciar o fluxo.', tempo: 'Agora', statusAtendimento: 'ativo', telefone: 'API Interna', isBot: true, unread: 0 },
    { id: 11, nome: 'Clínica São João', empresa: 'CSJ Saúde', email: 'contato@csj.com.br', tag: 'Integração', notas: 'Aguardando configuração de webhook.', texto: 'Temos uma dúvida sobre a integração da API.', tempo: '09:50', statusAtendimento: 'fila', telefone: '+55 81 91111-1111', unread: 3 },
    { id: 12, nome: 'João Pedro', empresa: 'Autônomo', email: 'jp@email.com', tag: 'Suporte', notas: 'Primeiro contato.', texto: 'Estou tentando acessar o painel e dá erro.', tempo: '09:48', statusAtendimento: 'fila', telefone: '+55 91 92222-2222', unread: 1 },
    { id: 13, nome: 'Mariana Santos', empresa: 'MS Consultoria', email: 'mariana@msconsult.com', tag: 'Vendas', notas: 'Solicitou proposta para 10 licenças.', texto: 'Poderiam me passar um orçamento formal?', tempo: '09:42', statusAtendimento: 'fila', telefone: '+55 11 93333-4444', unread: 0 },
  ]);

  const [atendimentosAnteriores] = useState<Record<string, { protocolo: string; data: string; operador: string; status: string; resumo: string; mensagens: { autor: string; hora: string; texto: string }[] }[]>>({
    '1': [
      {
        protocolo: '#2026-0891',
        data: '2026-11-28',
        operador: 'Luan Souza',
        status: 'Finalizado',
        resumo: 'Dúvida sobre migração de números do WhatsApp.',
        mensagens: [
          { autor: 'Carlos Silva', hora: '14:10', texto: 'Olá, consigo manter meu número atual?' },
          { autor: 'Luan Souza', hora: '14:12', texto: 'Sim! Fazemos a portabilidade pela API Oficial sem perder o número.' },
          { autor: 'Carlos Silva', hora: '14:15', texto: 'Perfeito, vou alinhar com meu sócio e retorno.' },
        ],
      },
      {
        protocolo: '#2026-0742',
        data: '2026-11-15',
        operador: 'Ana Clara',
        status: 'Finalizado',
        resumo: 'Envio de apresentação comercial.',
        mensagens: [
          { autor: 'Carlos Silva', hora: '10:02', texto: 'Podem enviar o PDF com os planos?' },
          { autor: 'Ana Clara', hora: '10:04', texto: 'Enviado no seu e-mail cadastrado!' },
        ],
      },
    ],
  });

  const [historicoChats, setHistoricoChats] = useState<Record<string, { autor: string; texto: string; isOperador: boolean }[]>>({
    '1': [{ autor: 'Carlos Silva', texto: 'Gostaria de saber o valor do plano Pro.', isOperador: false }],
    '6': [{ autor: 'Sistema', texto: 'Fluxo de 4 etapas e Agente IA prontos. Envie "Oi" para começar.', isOperador: false }],
    '102': [{ autor: 'Ana Clara', texto: 'Oi Luan, pode assumir a fila de Vendas por 5 min?', isOperador: false }],
  });

  const [chatAtivoId, setChatAtivoId] = useState<string | number | null>(6);
  const [mensagemUsuario, setMensagemUsuario] = useState('');
  const [botDigitando, setBotDigitando] = useState(false);
  const [etapaBot, setEtapaBot] = useState<number>(1);

  // MODAIS
  const [modalEmpresa, setModalEmpresa] = useState(false);
  const [formEmpresa, setFormEmpresa] = useState({ nome: '', cnpj: '', numeroWpp: '', plano: 'FutureChat Pro' });
  const [modalUsuario, setModalUsuario] = useState(false);
  const [formUsuario, setFormUsuario] = useState({ id: 0, nome: '', email: '', empresa: 'TechCorp Soluções', status: 'Ativo' });

  // ==========================================
  // EFEITOS DE API
  // ==========================================
  useEffect(() => {
    fetch('/api/empresas')
      .then(async (res) => {
        const dados = await res.json();
        setEmpresas(Array.isArray(dados) ? dados : []);
        setCarregandoEmpresas(false);
      })
      .catch(() => {
        setEmpresas([]);
        setCarregandoEmpresas(false);
      });
  }, []);

  useEffect(() => {
    fetch('/api/teste')
      .then((res) => res.json())
      .then((dados) => {
        if (dados.dados && dados.dados.length > 0) setOperador(dados.dados[0]);
        setCarregando(false);
      })
      .catch(() => setCarregando(false));
  }, []);

  // ==========================================
  // AÇÕES
  // ==========================================
  const selecionarAbaPrincipal = (id: string) => {
    setAbaAtiva(id);
    if (isMobile) {
      setMenuMobileAberto(false);
      if (id === 'mensagens') setChatAtivoId(null);
    }
  };

  const salvarNovaEmpresa = async () => {
    if (!formEmpresa.nome || !formEmpresa.cnpj) return alert('Preencha Nome e CNPJ.');
    const novaEmpresaMock = { id: Date.now(), ...formEmpresa, ativa: true };
    try {
      const res = await fetch('/api/empresas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formEmpresa),
      });
      if (res.ok) {
        const empresaCriada = await res.json();
        setEmpresas([empresaCriada, ...empresas]);
      } else {
        setEmpresas([novaEmpresaMock, ...empresas]);
      }
    } catch {
      setEmpresas([novaEmpresaMock, ...empresas]);
    }
    setModalEmpresa(false);
    setFormEmpresa({ nome: '', cnpj: '', numeroWpp: '', plano: 'FutureChat Pro' });
  };

  const salvarUsuario = () => {
    if (!formUsuario.nome || !formUsuario.email) return alert('Preencha os dados do usuário.');
    if (formUsuario.id === 0) setUsuarios([{ ...formUsuario, id: Date.now() }, ...usuarios]);
    else setUsuarios(usuarios.map((u) => (u.id === formUsuario.id ? formUsuario : u)));
    setModalUsuario(false);
  };

  const alternarStatusUsuario = (id: number) => {
    setUsuarios(usuarios.map((u) => (u.id === id ? { ...u, status: u.status === 'Ativo' ? 'Inativo' : 'Ativo' } : u)));
  };

  const assumirAtendimento = () => {
    if (!chatAtivoId) return;
    setContatos((prev) => prev.map((c) => (c.id === chatAtivoId ? { ...c, statusAtendimento: 'ativo' } : c)));
    setAbaChatSidebar('ativos');
  };

  const enviarMensagem = async () => {
    if (!mensagemUsuario.trim() || !chatAtivoId) return;
    const textoMensagem = mensagemUsuario;
    const chatId = String(chatAtivoId);
    const nomeAutor = operador ? operador.nome : 'Luan Souza';

    setHistoricoChats((prev) => ({
      ...prev,
      [chatId]: [...(prev[chatId] || []), { autor: nomeAutor, texto: textoMensagem, isOperador: true }],
    }));
    setMensagemUsuario('');

    const contatoAtual = contatos.find((c) => c.id === chatAtivoId);
    if (contatoAtual?.isBot) {
      const resultado = processarFluxo(etapaBot, textoMensagem);
      setEtapaBot(resultado.proximaEtapa);

      // Resposta direta do Gerenciador de Fluxo (Etapas 1 a 4)
      if (resultado.resposta && !resultado.usarIA) {
        setHistoricoChats((prev) => ({
          ...prev,
          [chatId]: [...(prev[chatId] || []), { autor: 'Fluxo Bot', texto: resultado.resposta!, isOperador: false }],
        }));
        return;
      }

      // Modo Agente de IA (Etapa 99 -> /api/bot)
      if (resultado.usarIA) {
        setBotDigitando(true);
        try {
          const resposta = await fetch('/api/bot', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mensagem: textoMensagem }),
          });
          const dados = await resposta.json();
          setHistoricoChats((prev) => ({
            ...prev,
            [chatId]: [
              ...(prev[chatId] || []),
              { autor: 'Agente IA', texto: dados.resposta || `Erro: ${dados.erro}`, isOperador: false },
            ],
          }));
        } catch {
          setHistoricoChats((prev) => ({
            ...prev,
            [chatId]: [...(prev[chatId] || []), { autor: 'Sistema', texto: 'Falha na conexão com a IA.', isOperador: false }],
          }));
        } finally {
          setBotDigitando(false);
        }
      }
    }
  };

  // ==========================================
  // RENDERIZAÇÃO: MENSAGENS
  // ==========================================
  const renderMensagens = () => {
    const qtdAtivos = contatos.filter((c) => c.statusAtendimento === 'ativo').length;
    const qtdFila = contatos.filter((c) => c.statusAtendimento === 'fila').length;

    let listaSidebar: any[] = [];
    if (abaChatSidebar === 'ativos') listaSidebar = contatos.filter((c) => c.statusAtendimento === 'ativo');
    if (abaChatSidebar === 'fila') listaSidebar = contatos.filter((c) => c.statusAtendimento === 'fila');
    if (abaChatSidebar === 'interno') listaSidebar = usuarios;

    if (buscaConversa.trim()) {
      const termo = buscaConversa.toLowerCase();
      listaSidebar = listaSidebar.filter((item) =>
        item.nome.toLowerCase().includes(termo) || (item.telefone && item.telefone.toLowerCase().includes(termo))
      );
    }

    const contatoAtivo =
      abaChatSidebar === 'interno'
        ? usuarios.find((u) => u.id === chatAtivoId)
        : contatos.find((c) => c.id === chatAtivoId);

    const isInterno = abaChatSidebar === 'interno';
    const isFila = !isInterno && contatoAtivo?.statusAtendimento === 'fila';
    const historicoAtual = chatAtivoId ? historicoChats[String(chatAtivoId)] || [] : [];

    const mostrarLista = !isMobile || !chatAtivoId;
    const mostrarChat = !isMobile || Boolean(chatAtivoId);

    const tabBtnStyle = (abaNome: string) => ({
      flex: 1,
      padding: '7px 4px',
      borderRadius: '6px',
      border: 'none',
      backgroundColor: abaChatSidebar === abaNome ? (abaNome === 'interno' ? cores.interno : cores.bgPanel) : 'transparent',
      color: abaChatSidebar === abaNome ? (abaNome === 'interno' ? '#FFF' : cores.textMain) : cores.textMuted,
      fontWeight: '600',
      cursor: 'pointer',
      transition: '0.2s',
      boxShadow: abaChatSidebar === abaNome ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
      fontSize: '12px',
    });

    return (
      <div style={{ display: 'flex', height: '100%', backgroundColor: cores.bgPanel, overflow: 'hidden' }}>
        {/* COLUNA 1: LISTA DE CONVERSAS */}
        {mostrarLista && (
          <div style={{ width: isMobile ? '100%' : '300px', borderRight: isMobile ? 'none' : `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
            <div style={{ padding: '14px', borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel }}>
              <div style={{ display: 'flex', backgroundColor: cores.bgSubtle, borderRadius: '8px', padding: '3px', marginBottom: '10px', gap: '3px' }}>
                <button onClick={() => { setAbaChatSidebar('ativos'); setChatAtivoId(null); }} style={tabBtnStyle('ativos')}>Ativos ({qtdAtivos})</button>
                <button onClick={() => { setAbaChatSidebar('fila'); setChatAtivoId(null); }} style={tabBtnStyle('fila')}>Fila ({qtdFila})</button>
                <button onClick={() => { setAbaChatSidebar('interno'); setChatAtivoId(null); }} style={tabBtnStyle('interno')}>Interno</button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', backgroundColor: cores.bgSubtle, borderRadius: '8px', padding: '8px 12px' }}>
                <span style={{ color: cores.textMuted, marginRight: '8px', display: 'flex' }}>{Icones.busca}</span>
                <input
                  type="text"
                  value={buscaConversa}
                  onChange={(e) => setBuscaConversa(e.target.value)}
                  placeholder="Buscar conversa..."
                  style={{ width: '100%', border: 'none', outline: 'none', backgroundColor: 'transparent', color: cores.textMain, fontSize: '13px' }}
                />
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto' }}>
              {listaSidebar.length === 0 && <p style={{ textAlign: 'center', color: cores.textMuted, marginTop: '40px', fontSize: '13px' }}>Nenhuma conversa encontrada.</p>}
              {listaSidebar.map((item) => {
                const ativo = item.id === chatAtivoId;
                const bgContato = ativo ? (temaEscuro ? '#1E293B' : isInterno ? '#F5F3FF' : '#EFF6FF') : 'transparent';
                const unread = item.unread || 0;

                return (
                  <div
                    key={item.id}
                    onClick={() => setChatAtivoId(item.id)}
                    style={{
                      padding: '13px 16px',
                      borderBottom: `1px solid ${cores.border}`,
                      borderLeft: ativo ? `3px solid ${isInterno ? cores.interno : cores.accent}` : '3px solid transparent',
                      backgroundColor: bgContato,
                      cursor: 'pointer',
                      display: 'flex',
                      gap: '12px',
                      transition: 'background-color 0.15s',
                    }}
                  >
                    <div style={{ width: '40px', height: '40px', flexShrink: 0, borderRadius: '50%', backgroundColor: ativo ? (isInterno ? cores.interno : cores.accent) : cores.bgSubtle, display: 'flex', alignItems: 'center', justifyContent: 'center', color: ativo ? '#FFF' : cores.textMain, fontWeight: '700', fontSize: '14px' }}>
                      {item.nome.charAt(0)}
                    </div>
                    <div style={{ flex: 1, overflow: 'hidden' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                        <span style={{ fontWeight: ativo ? '600' : '500', color: cores.textMain, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '72%' }}>{item.nome}</span>
                        <span style={{ fontSize: '11px', color: cores.textMuted }}>{item.tempo || 'Agora'}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <p style={{ margin: 0, fontSize: '12px', color: cores.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '82%' }}>
                          {item.texto || historicoChats[String(item.id)]?.slice(-1)[0]?.texto || '...'}
                        </p>
                        {unread > 0 && (
                          <span style={{ backgroundColor: cores.accent, color: '#FFF', fontSize: '10px', fontWeight: 'bold', minWidth: '18px', height: '18px', padding: '0 5px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '99px' }}>
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* COLUNA 2: ÁREA DE BATE-PAPO */}
        {mostrarChat && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: cores.bgScreen, minWidth: 0 }}>
            {contatoAtivo ? (
              <>
                <div style={{ height: '60px', padding: isMobile ? '0 12px' : '0 20px', borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    {isMobile && (
                      <button onClick={() => setChatAtivoId(null)} style={{ background: 'none', border: 'none', color: cores.accent, cursor: 'pointer', display: 'flex', padding: '4px' }}>
                        {Icones.voltar}
                      </button>
                    )}
                    <div style={{ width: '9px', height: '9px', borderRadius: '50%', flexShrink: 0, backgroundColor: isInterno ? cores.interno : isFila ? cores.warning : cores.success }} />
                    <span style={{ fontWeight: '600', color: cores.textMain, fontSize: '15px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{contatoAtivo.nome}</span>
                    {contatoAtivo.isBot && (
                      <span style={{ padding: '2px 8px', backgroundColor: cores.accent + '18', color: cores.accent, borderRadius: '6px', fontSize: '11px', fontWeight: '700' }}>
                        {etapaBot === 99 ? 'AGENTE IA' : `ETAPA ${etapaBot}/4`}
                      </span>
                    )}
                    {isFila && <span style={{ padding: '2px 8px', backgroundColor: cores.warning + '22', color: cores.warning, borderRadius: '6px', fontSize: '11px', fontWeight: '700' }}>NA FILA</span>}
                  </div>

                  {!isInterno && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        onClick={() => setModalHistoricoAberto(true)}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 12px', borderRadius: '8px', border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover, color: cores.textMain, fontSize: '13px', fontWeight: '600', cursor: 'pointer' }}
                      >
                        {Icones.historico} {!isMobile && 'Histórico'}
                      </button>
                      <button
                        onClick={() => setMostrarResumoCliente(!mostrarResumoCliente)}
                        title="Resumo do cliente"
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '34px', height: '34px', borderRadius: '8px', border: `1px solid ${mostrarResumoCliente ? cores.accent : cores.border}`, backgroundColor: mostrarResumoCliente ? cores.accent + '15' : cores.bgHover, color: mostrarResumoCliente ? cores.accent : cores.textMuted, cursor: 'pointer' }}
                      >
                        {Icones.info}
                      </button>
                    </div>
                  )}
                </div>

                {/* MENSAGENS */}
                <div style={{ flex: 1, overflowY: 'auto', padding: isMobile ? '16px' : '24px' }}>
                  {historicoAtual.map((msg, index) => {
                    let bgColor = msg.isOperador ? cores.bgChatUsuario : msg.autor.includes('IA') || msg.autor.includes('Fluxo') ? cores.bgChatBot : cores.bgChatContato;
                    if (isInterno) bgColor = msg.isOperador ? cores.interno : cores.bgChatContato;
                    const txtColor = msg.isOperador ? '#FFF' : cores.textMain;

                    return (
                      <div key={index} style={{ marginBottom: '14px', display: 'flex', flexDirection: 'column', alignItems: msg.isOperador ? 'flex-end' : 'flex-start' }}>
                        <span style={{ fontSize: '11px', color: cores.textMuted, marginBottom: '4px', padding: '0 4px', fontWeight: '600' }}>{msg.autor}</span>
                        <div style={{ padding: '11px 15px', borderRadius: '14px', backgroundColor: bgColor, color: txtColor, maxWidth: isMobile ? '86%' : '68%', lineHeight: '1.5', fontSize: '14px', whiteSpace: 'pre-wrap', border: msg.isOperador ? 'none' : `1px solid ${cores.border}` }}>
                          {msg.texto}
                        </div>
                      </div>
                    );
                  })}
                  {botDigitando && <p style={{ color: cores.textMuted, fontSize: '13px', fontStyle: 'italic' }}>Agente IA digitando...</p>}
                </div>

                {/* CAMPO DE ENVIO */}
                <div style={{ padding: isMobile ? '10px 12px' : '14px 20px', backgroundColor: cores.bgPanel, borderTop: `1px solid ${cores.border}` }}>
                  {isFila ? (
                    <button onClick={assumirAtendimento} style={{ width: '100%', padding: '13px', backgroundColor: cores.success, color: '#FFF', border: 'none', borderRadius: '10px', fontSize: '14px', fontWeight: '700', cursor: 'pointer' }}>
                      Assumir Atendimento
                    </button>
                  ) : (
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                      <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: cores.textMuted, padding: '6px' }}>{Icones.anexo}</button>
                      <input
                        type="text"
                        value={mensagemUsuario}
                        onChange={(e) => setMensagemUsuario(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && enviarMensagem()}
                        placeholder={isInterno ? 'Mensagem interna...' : 'Digite sua mensagem...'}
                        style={{ flex: 1, padding: '12px 16px', borderRadius: '24px', border: `1px solid ${cores.border}`, fontSize: '14px', outline: 'none', backgroundColor: cores.bgHover, color: cores.textMain }}
                      />
                      <button onClick={enviarMensagem} disabled={botDigitando} style={{ width: '42px', height: '42px', flexShrink: 0, backgroundColor: isInterno ? cores.interno : cores.accent, color: '#FFF', border: 'none', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {Icones.enviar}
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: cores.textMuted, fontSize: '15px' }}>
                Selecione uma conversa para iniciar
              </div>
            )}
          </div>
        )}

        {/* COLUNA 3: RESUMO DE INFORMAÇÕES DO CLIENTE */}
        {!isInterno && contatoAtivo && mostrarResumoCliente && (
          <aside style={
            isMobile
              ? { position: 'fixed', top: '56px', right: 0, bottom: 0, width: '85%', maxWidth: '300px', backgroundColor: cores.bgPanel, borderLeft: `1px solid ${cores.border}`, zIndex: 80, padding: '20px', overflowY: 'auto', boxShadow: '-4px 0 20px rgba(0,0,0,0.15)' }
              : { width: '280px', borderLeft: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, padding: '20px', overflowY: 'auto', flexShrink: 0 }
          }>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <span style={{ fontSize: '12px', fontWeight: '700', color: cores.textMuted, letterSpacing: '0.6px' }}>RESUMO DO CLIENTE</span>
              <button onClick={() => setMostrarResumoCliente(false)} style={{ background: 'none', border: 'none', color: cores.textMuted, cursor: 'pointer', display: 'flex' }}>{Icones.fechar}</button>
            </div>

            <div style={{ textAlign: 'center', paddingBottom: '20px', borderBottom: `1px solid ${cores.border}`, marginBottom: '20px' }}>
              <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: cores.accent + '18', color: cores.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', fontWeight: '700', margin: '0 auto 12px' }}>
                {contatoAtivo.nome.charAt(0)}
              </div>
              <h3 style={{ margin: '0 0 4px 0', fontSize: '16px', color: cores.textMain }}>{contatoAtivo.nome}</h3>
              <span style={{ fontSize: '12px', color: cores.textMuted }}>{contatoAtivo.empresa || 'Cliente'}</span>
              {contatoAtivo.tag && (
                <div style={{ marginTop: '10px' }}>
                  <span style={{ padding: '4px 10px', borderRadius: '99px', backgroundColor: cores.accent + '15', color: cores.accent, fontSize: '11px', fontWeight: '700' }}>{contatoAtivo.tag}</span>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '13px', marginBottom: '20px' }}>
              <div>
                <div style={{ fontSize: '11px', color: cores.textMuted, marginBottom: '2px' }}>WhatsApp</div>
                <div style={{ color: cores.textMain, fontWeight: '500' }}>{contatoAtivo.telefone || '-'}</div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: cores.textMuted, marginBottom: '2px' }}>E-mail</div>
                <div style={{ color: cores.textMain, fontWeight: '500' }}>{contatoAtivo.email || '-'}</div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: cores.textMuted, marginBottom: '4px' }}>Anotações internas</div>
                <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: cores.bgSubtle, color: cores.textMain, fontSize: '12px', lineHeight: '1.45' }}>
                  {contatoAtivo.notas || 'Nenhuma observação registrada.'}
                </div>
              </div>
            </div>

            <button
              onClick={() => setModalHistoricoAberto(true)}
              style={{ width: '100%', padding: '10px', borderRadius: '8px', border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover, color: cores.accent, fontWeight: '600', fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
            >
              {Icones.historico} Ver histórico completo
            </button>
          </aside>
        )}
      </div>
    );
  };

  // ==========================================
  // RENDERIZAÇÃO: CONFIGURAÇÕES
  // ==========================================
  const renderConfiguracoes = () => {
    const grupos = [
      { label: 'CONTA', items: [{ id: 'perfil', nome: 'Perfil da Conta' }, { id: 'empresas', nome: 'Empresas / Filiais' }] },
      { label: 'ATENDIMENTO', items: [{ id: 'numeros', nome: 'Canais de WhatsApp' }, { id: 'usuarios', nome: 'Operadores' }, { id: 'departamentos', nome: 'Departamentos' }] },
      { label: 'AUTOMAÇÃO', items: [{ id: 'fluxo', nome: 'Fluxo do Bot (4 Etapas)' }] },
    ];
    const todosItens = grupos.flatMap((g) => g.items);

    return (
      <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', height: '100%' }}>
        {isMobile ? (
          <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', padding: '12px 16px', backgroundColor: cores.bgPanel, borderBottom: `1px solid ${cores.border}`, flexShrink: 0 }}>
            {todosItens.map((item) => (
              <button key={item.id} onClick={() => setAbaConfig(item.id)} style={{ padding: '8px 14px', borderRadius: '20px', border: `1px solid ${abaConfig === item.id ? cores.accent : cores.border}`, backgroundColor: abaConfig === item.id ? cores.accent : cores.bgHover, color: abaConfig === item.id ? '#FFF' : cores.textMain, fontSize: '13px', fontWeight: '600', whiteSpace: 'nowrap', cursor: 'pointer' }}>
                {item.nome}
              </button>
            ))}
          </div>
        ) : (
          <div style={{ width: '240px', backgroundColor: cores.bgPanel, borderRight: `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
            <div style={{ padding: '20px', borderBottom: `1px solid ${cores.border}` }}>
              <h3 style={{ color: cores.textMain, margin: 0, fontSize: '16px' }}>Configurações</h3>
            </div>
            <div style={{ padding: '14px', flex: 1, overflowY: 'auto' }}>
              {grupos.map((grupo, gIdx) => (
                <div key={gIdx} style={{ marginBottom: '20px' }}>
                  <div style={{ fontSize: '11px', fontWeight: '700', color: cores.textMuted, marginBottom: '6px', paddingLeft: '10px', letterSpacing: '0.8px' }}>{grupo.label}</div>
                  {grupo.items.map((item) => (
                    <div key={item.id} onClick={() => setAbaConfig(item.id)} style={{ padding: '9px 10px', borderRadius: '8px', color: abaConfig === item.id ? cores.accent : cores.textMain, backgroundColor: abaConfig === item.id ? cores.accent + '14' : 'transparent', fontWeight: abaConfig === item.id ? '600' : '500', cursor: 'pointer', fontSize: '14px', marginBottom: '2px' }}>
                      {item.nome}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        <div style={{ flex: 1, padding: isMobile ? '16px' : '32px', overflowY: 'auto', backgroundColor: cores.bgScreen }}>
          {abaConfig === 'empresas' && (
            <div style={{ backgroundColor: cores.bgPanel, borderRadius: '12px', padding: '24px', border: `1px solid ${cores.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '12px', flexWrap: 'wrap' }}>
                <h2 style={{ color: cores.textMain, fontSize: '18px', margin: 0 }}>Empresas Cadastradas</h2>
                <button onClick={() => setModalEmpresa(true)} style={{ padding: '9px 16px', backgroundColor: cores.accent, color: '#FFF', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer' }}>+ Cadastrar Empresa</button>
              </div>
              {carregandoEmpresas ? <p style={{ color: cores.textMuted }}>Buscando...</p> : (
                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(260px, 1fr))', gap: '16px' }}>
                  {empresas.map((emp) => (
                    <div key={emp.id} style={{ padding: '18px', border: `1px solid ${cores.border}`, borderRadius: '12px', backgroundColor: cores.bgHover }}>
                      <h3 style={{ margin: '0 0 8px 0', fontSize: '16px', color: cores.textMain }}>{emp.nome}</h3>
                      <p style={{ margin: '0 0 4px 0', fontSize: '13px', color: cores.textMuted }}><strong>CNPJ:</strong> {emp.cnpj}</p>
                      <p style={{ margin: 0, fontSize: '13px', color: cores.textMuted }}><strong>WPP:</strong> {emp.numeroWpp}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {abaConfig === 'usuarios' && (
            <div style={{ backgroundColor: cores.bgPanel, borderRadius: '12px', padding: '24px', border: `1px solid ${cores.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '12px', flexWrap: 'wrap' }}>
                <h2 style={{ color: cores.textMain, fontSize: '18px', margin: 0 }}>Operadores</h2>
                <button onClick={() => { setFormUsuario({ id: 0, nome: '', email: '', empresa: 'TechCorp Soluções', status: 'Ativo' }); setModalUsuario(true); }} style={{ padding: '9px 16px', backgroundColor: cores.accent, color: '#FFF', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer' }}>+ Cadastrar Operador</button>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', minWidth: '460px', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: `1px solid ${cores.border}` }}>
                      <th style={{ padding: '12px', color: cores.textMuted, fontSize: '12px' }}>OPERADOR</th>
                      <th style={{ padding: '12px', color: cores.textMuted, fontSize: '12px' }}>STATUS</th>
                      <th style={{ padding: '12px', color: cores.textMuted, fontSize: '12px', textAlign: 'right' }}>AÇÕES</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usuarios.map((u) => (
                      <tr key={u.id} style={{ borderBottom: `1px solid ${cores.border}` }}>
                        <td style={{ padding: '12px' }}>
                          <div style={{ color: cores.textMain, fontWeight: '600', fontSize: '14px' }}>{u.nome}</div>
                          <div style={{ color: cores.textMuted, fontSize: '12px' }}>{u.email}</div>
                        </td>
                        <td style={{ padding: '12px' }}>
                          <span style={{ padding: '4px 10px', borderRadius: '99px', fontSize: '12px', fontWeight: '600', backgroundColor: u.status === 'Ativo' ? cores.success + '20' : cores.danger + '20', color: u.status === 'Ativo' ? cores.success : cores.danger }}>{u.status}</span>
                        </td>
                        <td style={{ padding: '12px', textAlign: 'right' }}>
                          <button onClick={() => alternarStatusUsuario(u.id)} style={{ padding: '6px 12px', backgroundColor: 'transparent', border: `1px solid ${cores.border}`, color: cores.textMain, borderRadius: '6px', fontSize: '12px', fontWeight: '600', cursor: 'pointer' }}>
                            {u.status === 'Ativo' ? 'Desativar' : 'Ativar'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {abaConfig === 'fluxo' && (
            <div style={{ backgroundColor: cores.bgPanel, borderRadius: '12px', padding: '24px', border: `1px solid ${cores.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h2 style={{ color: cores.textMain, fontSize: '18px', margin: '0 0 4px 0' }}>Gerenciador de Fluxo (4 Etapas + Agente IA)</h2>
                  <span style={{ fontSize: '13px', color: cores.textMuted }}>Ativo no chat &ldquo;Assistente IA (Teste)&rdquo;. Etapa atual do teste: <strong>{etapaBot === 99 ? 'Agente IA Livre' : `Etapa ${etapaBot}`}</strong></span>
                </div>
                <button
                  onClick={() => {
                    setEtapaBot(1);
                    setAbaAtiva('mensagens');
                    setAbaChatSidebar('ativos');
                    setChatAtivoId(6);
                  }}
                  style={{ padding: '9px 16px', backgroundColor: cores.accent, color: '#FFF', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer' }}
                >
                  Testar Fluxo no Chat
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, 1fr)', gap: '16px' }}>
                {etapasPadrao.map((etapa) => (
                  <div key={etapa.id} style={{ padding: '18px', borderRadius: '12px', border: `1px solid ${etapaBot === etapa.id ? cores.accent : cores.border}`, backgroundColor: cores.bgHover }}>
                    <div style={{ fontWeight: '700', color: cores.accent, fontSize: '14px', marginBottom: '6px' }}>{etapa.titulo}</div>
                    <div style={{ fontSize: '13px', color: cores.textMuted }}>{etapa.descricao}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {['perfil', 'numeros', 'departamentos'].includes(abaConfig) && (
            <div style={{ backgroundColor: cores.bgPanel, borderRadius: '12px', padding: '40px', border: `1px solid ${cores.border}`, textAlign: 'center', color: cores.textMuted }}>
              Módulo de <strong style={{ color: cores.textMain }}>{abaConfig}</strong> pronto para integração.
            </div>
          )}
        </div>
      </div>
    );
  };

  // ==========================================
  // CONTEÚDO DA BARRA LATERAL (RECOLHÍVEL)
  // ==========================================
  const sidebarCompacta = !isMobile && menuRecolhido;

  const renderConteudoSidebar = () => (
    <>
      <div style={{ height: '60px', padding: sidebarCompacta ? '0' : '0 18px', borderBottom: `1px solid ${cores.border}`, display: 'flex', justifyContent: sidebarCompacta ? 'center' : 'space-between', alignItems: 'center' }}>
        {!sidebarCompacta && <h2 style={{ fontSize: '20px', fontWeight: '900', color: cores.accent, margin: 0, letterSpacing: '-0.5px' }}>FutureChat</h2>}
        {isMobile ? (
          <button onClick={() => setMenuMobileAberto(false)} style={{ background: 'none', border: 'none', color: cores.textMuted, cursor: 'pointer', display: 'flex' }}>{Icones.fechar}</button>
        ) : (
          <button
            onClick={() => setMenuRecolhido(!menuRecolhido)}
            title={sidebarCompacta ? 'Expandir menu' : 'Recolher menu'}
            style={{ background: cores.bgSubtle, border: 'none', color: cores.textMuted, cursor: 'pointer', width: '30px', height: '30px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {sidebarCompacta ? Icones.expandir : Icones.recolher}
          </button>
        )}
      </div>

      <ul style={{ listStyle: 'none', padding: sidebarCompacta ? '12px 8px' : '12px', margin: 0, flex: 1 }}>
        {[
          { id: 'supervisao', icon: Icones.supervisao, label: 'Supervisão' },
          { id: 'mensagens', icon: Icones.mensagens, label: 'Mensagens' },
          { id: 'relatorios', icon: Icones.relatorios, label: 'Relatórios' },
          { id: 'configuracoes', icon: Icones.config, label: 'Configurações' },
        ].map((item) => {
          const ativo = abaAtiva === item.id;
          return (
            <li
              key={item.id}
              title={sidebarCompacta ? item.label : ''}
              onClick={() => selecionarAbaPrincipal(item.id)}
              style={{
                padding: sidebarCompacta ? '12px 0' : '11px 14px',
                justifyContent: sidebarCompacta ? 'center' : 'flex-start',
                backgroundColor: ativo ? cores.accent + '14' : 'transparent',
                color: ativo ? cores.accent : cores.textMain,
                borderRadius: '10px',
                marginBottom: '4px',
                cursor: 'pointer',
                fontWeight: ativo ? '600' : '500',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                fontSize: '14px',
              }}
            >
              {item.icon} {!sidebarCompacta && item.label}
            </li>
          );
        })}
      </ul>

      <div style={{ padding: sidebarCompacta ? '12px 8px' : '16px', borderTop: `1px solid ${cores.border}` }}>
        <div
          onClick={() => setTemaEscuro(!temaEscuro)}
          title={temaEscuro ? 'Modo Claro' : 'Modo Escuro'}
          style={{ display: 'flex', alignItems: 'center', justifyContent: sidebarCompacta ? 'center' : 'flex-start', gap: '10px', cursor: 'pointer', marginBottom: '14px', padding: '8px', borderRadius: '8px', backgroundColor: cores.bgSubtle }}
        >
          <div style={{ color: cores.textMain, display: 'flex' }}>{temaEscuro ? Icones.sol : Icones.lua}</div>
          {!sidebarCompacta && <span style={{ color: cores.textMain, fontSize: '13px', fontWeight: '500' }}>{temaEscuro ? 'Modo Claro' : 'Modo Escuro'}</span>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: sidebarCompacta ? 'center' : 'flex-start', gap: '10px' }}>
          <div style={{ width: '36px', height: '36px', flexShrink: 0, borderRadius: '50%', backgroundColor: cores.accent, color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '14px' }}>
            {operador ? operador.nome.charAt(0) : 'L'}
          </div>
          {!sidebarCompacta && (
            <div style={{ overflow: 'hidden' }}>
              <span style={{ display: 'block', color: cores.textMain, fontWeight: '600', fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {carregando ? 'Carregando...' : operador ? operador.nome : 'Luan Souza'}
              </span>
              <span style={{ color: cores.success, fontSize: '11px', fontWeight: '600' }}>● Online</span>
            </div>
          )}
        </div>
      </div>
    </>
  );

  // ==========================================
  // MODAL DE HISTÓRICO DE ATENDIMENTOS
  // ==========================================
  const contatoParaHistorico = contatos.find((c) => c.id === chatAtivoId);
  const listaHistorico = (chatAtivoId ? atendimentosAnteriores[String(chatAtivoId)] || [] : []).filter((h) =>
    !filtroDataHistorico || h.data === filtroDataHistorico
  );

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: isMobile ? 'column' : 'row', height: '100dvh', width: '100vw', backgroundColor: cores.bgScreen, fontFamily: 'system-ui, -apple-system, sans-serif', overflow: 'hidden' }}>
      {isMobile && (
        <header style={{ height: '56px', backgroundColor: cores.bgPanel, borderBottom: `1px solid ${cores.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', flexShrink: 0, zIndex: 20 }}>
          <button onClick={() => setMenuMobileAberto(true)} style={{ background: 'none', border: 'none', color: cores.textMain, cursor: 'pointer', display: 'flex' }}>{Icones.menu}</button>
          <span style={{ fontSize: '18px', fontWeight: '800', color: cores.accent }}>FutureChat</span>
          <div style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: cores.accent, color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 'bold' }}>L</div>
        </header>
      )}

      {isMobile && menuMobileAberto && <div onClick={() => setMenuMobileAberto(false)} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 90 }} />}

      <nav
        style={
          isMobile
            ? { position: 'fixed', top: 0, bottom: 0, left: 0, width: '250px', backgroundColor: cores.bgPanel, borderRight: `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', zIndex: 100, transform: menuMobileAberto ? 'translateX(0)' : 'translateX(-100%)', transition: 'transform 0.25s ease' }
            : { width: sidebarCompacta ? '68px' : '230px', backgroundColor: cores.bgPanel, borderRight: `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', flexShrink: 0, transition: 'width 0.2s ease', zIndex: 10 }
        }
      >
        {renderConteudoSidebar()}
      </nav>

      <main style={{ flex: 1, padding: abaAtiva === 'configuracoes' || abaAtiva === 'mensagens' ? '0' : '24px', overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{ flex: 1, minHeight: 0 }}>
          {abaAtiva === 'mensagens' && renderMensagens()}
          {abaAtiva === 'configuracoes' && renderConfiguracoes()}
          {abaAtiva === 'supervisao' && <div style={{ color: cores.textMuted }}>Tela de Supervisão em construção.</div>}
          {abaAtiva === 'relatorios' && <div style={{ color: cores.textMuted }}>Tela de Relatórios em construção.</div>}
        </div>
      </main>

      {/* MODAL HISTÓRICO DE ATENDIMENTOS */}
      {modalHistoricoAberto && contatoParaHistorico && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999, padding: '16px' }}>
          <div style={{ backgroundColor: cores.bgPanel, borderRadius: '16px', width: '100%', maxWidth: '580px', maxHeight: '85vh', border: `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '18px 24px', borderBottom: `1px solid ${cores.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '18px', color: cores.textMain }}>Histórico de Atendimentos</h2>
                <span style={{ fontSize: '12px', color: cores.textMuted }}>{contatoParaHistorico.nome} • {contatoParaHistorico.telefone}</span>
              </div>
              <button onClick={() => setModalHistoricoAberto(false)} style={{ background: 'none', border: 'none', color: cores.textMuted, cursor: 'pointer' }}>{Icones.fechar}</button>
            </div>

            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgHover, display: 'flex', alignItems: 'center', gap: '12px' }}>
              <label style={{ fontSize: '12px', fontWeight: '600', color: cores.textMuted }}>Filtrar por data:</label>
              <input type="date" value={filtroDataHistorico} onChange={(e) => setFiltroDataHistorico(e.target.value)} style={{ padding: '6px 10px', borderRadius: '8px', border: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, color: cores.textMain, fontSize: '13px' }} />
              {filtroDataHistorico && (
                <button onClick={() => setFiltroDataHistorico('')} style={{ background: 'none', border: 'none', color: cores.accent, fontSize: '12px', fontWeight: '600', cursor: 'pointer' }}>Limpar</button>
              )}
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
              {listaHistorico.length === 0 ? (
                <p style={{ textAlign: 'center', color: cores.textMuted, fontSize: '14px', padding: '32px 0' }}>Nenhum atendimento anterior encontrado para este filtro.</p>
              ) : (
                listaHistorico.map((item) => (
                  <div key={item.protocolo} style={{ marginBottom: '16px', padding: '16px', borderRadius: '12px', border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', fontSize: '12px' }}>
                      <strong style={{ color: cores.accent }}>{item.protocolo} • {item.data}</strong>
                      <span style={{ color: cores.success, fontWeight: '600' }}>{item.status}</span>
                    </div>
                    <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: cores.textMain }}><strong>Resumo:</strong> {item.resumo} (Operador: {item.operador})</p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '10px', borderTop: `1px solid ${cores.border}` }}>
                      {item.mensagens.map((m, i) => (
                        <div key={i} style={{ fontSize: '12px', color: cores.textMuted }}>
                          <strong style={{ color: cores.textMain }}>{m.autor}</strong> ({m.hora}): {m.texto}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL EMPRESA */}
      {modalEmpresa && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999, padding: '16px' }}>
          <div style={{ backgroundColor: cores.bgPanel, padding: '24px', borderRadius: '16px', width: '100%', maxWidth: '400px', border: `1px solid ${cores.border}` }}>
            <h2 style={{ margin: '0 0 20px 0', fontSize: '18px', color: cores.textMain }}>Cadastrar Empresa</h2>
            <input placeholder="Nome da empresa" value={formEmpresa.nome} onChange={(e) => setFormEmpresa({ ...formEmpresa, nome: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: `1px solid ${cores.border}`, borderRadius: '8px', marginBottom: '12px', backgroundColor: cores.bgHover, color: cores.textMain }} />
            <input placeholder="CNPJ" value={formEmpresa.cnpj} onChange={(e) => setFormEmpresa({ ...formEmpresa, cnpj: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: `1px solid ${cores.border}`, borderRadius: '8px', marginBottom: '12px', backgroundColor: cores.bgHover, color: cores.textMain }} />
            <input placeholder="WhatsApp" value={formEmpresa.numeroWpp} onChange={(e) => setFormEmpresa({ ...formEmpresa, numeroWpp: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: `1px solid ${cores.border}`, borderRadius: '8px', marginBottom: '20px', backgroundColor: cores.bgHover, color: cores.textMain }} />
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button onClick={() => setModalEmpresa(false)} style={{ padding: '9px 16px', backgroundColor: cores.bgHover, color: cores.textMain, border: `1px solid ${cores.border}`, borderRadius: '8px', cursor: 'pointer' }}>Cancelar</button>
              <button onClick={salvarNovaEmpresa} style={{ padding: '9px 16px', backgroundColor: cores.accent, color: '#FFF', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer' }}>Salvar</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL USUÁRIO */}
      {modalUsuario && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999, padding: '16px' }}>
          <div style={{ backgroundColor: cores.bgPanel, padding: '24px', borderRadius: '16px', width: '100%', maxWidth: '400px', border: `1px solid ${cores.border}` }}>
            <h2 style={{ margin: '0 0 20px 0', fontSize: '18px', color: cores.textMain }}>{formUsuario.id === 0 ? 'Cadastrar Operador' : 'Editar Operador'}</h2>
            <input placeholder="Nome" value={formUsuario.nome} onChange={(e) => setFormUsuario({ ...formUsuario, nome: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: `1px solid ${cores.border}`, borderRadius: '8px', marginBottom: '12px', backgroundColor: cores.bgHover, color: cores.textMain }} />
            <input placeholder="E-mail" type="email" value={formUsuario.email} onChange={(e) => setFormUsuario({ ...formUsuario, email: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: `1px solid ${cores.border}`, borderRadius: '8px', marginBottom: '20px', backgroundColor: cores.bgHover, color: cores.textMain }} />
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button onClick={() => setModalUsuario(false)} style={{ padding: '9px 16px', backgroundColor: cores.bgHover, color: cores.textMain, border: `1px solid ${cores.border}`, borderRadius: '8px', cursor: 'pointer' }}>Cancelar</button>
              <button onClick={salvarUsuario} style={{ padding: '9px 16px', backgroundColor: cores.accent, color: '#FFF', border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer' }}>Salvar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}