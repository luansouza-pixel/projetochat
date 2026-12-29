import React, { useState } from 'react';
import { api, useDados } from '../lib/cliente';
import { FotoProduto } from './FotoProduto';
import { ModalEnviarOrcamento } from './orcamento/ModalEnviarOrcamento';
import { NovoOrcamento } from './orcamento/NovoOrcamento';
import { useSessao } from './Sessao';
import { Botao, Campo, Celula, Mensagem, Modal, Painel, Selo, Tabela, useUi } from './ui';

// Orçamentos feitos no painel e pelo WhatsApp: pendentes, atendidos e cancelados, com PDF e envio por mensagem.

type Status = 'RASCUNHO' | 'ENVIANDO' | 'ENVIADO' | 'ERRO' | 'CONVERTIDO' | 'EXPIRADO' | 'CANCELADO' | 'SALVO';
type Situacao = 'PENDENTE' | 'ATENDIDO' | 'CANCELADO';
type Resumo = {
  id: number;
  numero: number;
  nunota: number | null;
  status: Status;
  situacao: Situacao;
  /** Concluído: pode ser enviado e marcado */
  pronto: boolean;
  teste: boolean;
  instalador: string | null;
  clienteNome: string | null;
  totalNota: number | null;
  criadoEm: string;
  validoAte: string | null;
};
type Lista = { itens: Resumo[]; total: number; pagina: number; porPagina: number };
type Detalhe = Resumo & {
  codParc: number | null;
  codEmp: number | null;
  clienteTelefone: string | null;
  enviadoEm: string | null;
  tabelaNome: string | null;
  criadoPor: string | null;
  atendidoEm: string | null;
  erro: string | null;
  arquivo: { id: number; nome: string } | null;
  itens: { codProd: number; descricao: string; unidade: string | null; quantidade: number; precoUnitario: number | null; total: number | null }[];
};
type ResumoMes = { pendentes: number; valorPendente: number; atendidosNoMes: number; totalNoMes: number };

const ABAS: { id: Situacao | ''; nome: string }[] = [
  { id: 'PENDENTE', nome: 'Pendentes' },
  { id: 'ATENDIDO', nome: 'Atendidos' },
  { id: 'CANCELADO', nome: 'Cancelados' },
  { id: '', nome: 'Todos' },
];
const NOME_SITUACAO: Record<Situacao, string> = { PENDENTE: 'Pendente', ATENDIDO: 'Atendido', CANCELADO: 'Cancelado' };

const moeda = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const data = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');
const quantidade = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const venceu = (o: Resumo) => o.situacao === 'PENDENTE' && !!o.validoAte && new Date(o.validoAte) < new Date();

type Filtros = { instalador: string; cliente: string; de: string; ate: string };
const SEM_FILTROS: Filtros = { instalador: '', cliente: '', de: '', ate: '' };

function urlDaLista(situacao: Situacao | '', f: Filtros, pagina: number) {
  const q = new URLSearchParams();
  if (situacao) q.set('situacao', situacao);
  for (const [nome, valor] of Object.entries(f)) if (valor.trim()) q.set(nome, valor.trim());
  q.set('pagina', String(pagina));
  return `/api/orcamentos?${q}`;
}

function SeloSituacao({ o }: { o: Resumo }) {
  const { cores } = useUi();
  if (o.status === 'ERRO') return <Selo cor={cores.danger}>Com erro</Selo>;
  if (o.status === 'ENVIANDO') return <Selo cor={cores.warning}>Gravando</Selo>;
  if (o.status === 'RASCUNHO') return <Selo cor={cores.textMuted}>Em montagem</Selo>;
  const cor = o.situacao === 'ATENDIDO' ? cores.success : o.situacao === 'CANCELADO' ? cores.textMuted : cores.warning;
  return <Selo cor={cor}>{NOME_SITUACAO[o.situacao]}</Selo>;
}

export function TelaOrcamentos() {
  const { cores, isMobile, avisar } = useUi();
  const { pode } = useSessao();
  const [criando, setCriando] = useState(false);
  const [situacao, setSituacao] = useState<Situacao | ''>('PENDENTE');
  const [edicao, setEdicao] = useState<Filtros>(SEM_FILTROS);
  const [aplicados, setAplicados] = useState<Filtros>(SEM_FILTROS);
  const [pagina, setPagina] = useState(1);
  const [abertoId, setAbertoId] = useState<number | null>(null);
  const [enviar, setEnviar] = useState<Resumo | null>(null);
  const [mudando, setMudando] = useState<number | null>(null);
  const lista = useDados<Lista>(urlDaLista(situacao, aplicados, pagina), 30000);
  const resumo = useDados<ResumoMes>('/api/orcamentos/resumo', 30000);
  const { dados: deTeste } = useDados<Lista>('/api/orcamentos?status=ENVIADO&teste=1');
  const { dados, erro } = lista;

  const atualizar = () => {
    lista.recarregar();
    resumo.recarregar();
  };
  if (criando) {
    return (
      <NovoOrcamento
        aoFechar={() => {
          setCriando(false);
          atualizar();
        }}
      />
    );
  }

  const filtrar = (f: Filtros) => {
    setEdicao(f);
    setAplicados(f);
    setPagina(1);
  };
  const comEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && filtrar(edicao);
  const temFiltro = Object.values(aplicados).some(Boolean);
  const paginas = dados ? Math.max(1, Math.ceil(dados.total / dados.porPagina)) : 1;

  const mudarSituacao = async (o: Resumo, nova: Situacao) => {
    if (nova === 'CANCELADO' && !window.confirm(`Cancelar o orçamento nº ${o.numero}? Ele vai para Cancelados e não pode mais ser enviado.`)) return;
    setMudando(o.id);
    try {
      await api(`/api/orcamentos/${o.id}`, { metodo: 'PATCH', corpo: { situacao: nova } });
      avisar(nova === 'ATENDIDO' ? `Orçamento nº ${o.numero} atendido.` : nova === 'CANCELADO' ? `Orçamento nº ${o.numero} cancelado.` : `Orçamento nº ${o.numero} voltou para Pendentes.`, 'ok');
      setAbertoId(null);
      atualizar();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setMudando(null);
    }
  };

  return (
    <Painel titulo="Orçamentos" subtitulo="Feitos aqui no painel e pelos instaladores no WhatsApp." acao={<Botao onClick={() => setCriando(true)}>+ Novo orçamento</Botao>}>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: 10, marginBottom: 18 }}>
        {(
          [
            ['Pendentes', resumo.dados ? String(resumo.dados.pendentes) : '—'],
            ['Valor pendente', moeda(resumo.dados?.valorPendente)],
            ['Atendidos no mês', resumo.dados ? String(resumo.dados.atendidosNoMes) : '—'],
            ['Orçado no mês', moeda(resumo.dados?.totalNoMes)],
          ] as const
        ).map(([rotulo, valor]) => (
          <div key={rotulo} style={{ border: `1px solid ${cores.border}`, borderRadius: 10, padding: '10px 12px' }}>
            <div style={{ fontSize: 12, color: cores.textMuted }}>{rotulo}</div>
            <div className="fc-num" style={{ fontSize: 18, fontWeight: 700, color: cores.textMain, marginTop: 2 }}>{valor}</div>
          </div>
        ))}
      </div>

      <div role="tablist" aria-label="Situação" style={{ display: 'flex', gap: 4, overflowX: 'auto', borderBottom: `1px solid ${cores.border}`, marginBottom: 14 }}>
        {ABAS.map((a) => (
          <button
            key={a.nome}
            type="button"
            role="tab"
            aria-selected={situacao === a.id}
            onClick={() => {
              setSituacao(a.id);
              setPagina(1);
            }}
            style={{ padding: '9px 14px', background: 'none', border: 'none', borderBottom: `2px solid ${situacao === a.id ? cores.accentTexto : 'transparent'}`, color: situacao === a.id ? cores.accentTexto : cores.textMuted, fontWeight: 600, fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap' }}
          >
            {a.nome}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 6 }}>
        <Campo rotulo="Instalador" placeholder="Parte do nome" value={edicao.instalador} onChange={(e) => setEdicao({ ...edicao, instalador: e.target.value })} onKeyDown={comEnter} />
        <Campo rotulo="Cliente" placeholder="Parte do nome" value={edicao.cliente} onChange={(e) => setEdicao({ ...edicao, cliente: e.target.value })} onKeyDown={comEnter} />
        <Campo rotulo="De" type="date" value={edicao.de} onChange={(e) => setEdicao({ ...edicao, de: e.target.value })} />
        <Campo rotulo="Até" type="date" value={edicao.ate} onChange={(e) => setEdicao({ ...edicao, ate: e.target.value })} />
        <div style={{ marginBottom: 12, display: 'flex', gap: 6 }}>
          <Botao variante="secundario" onClick={() => filtrar(edicao)}>Filtrar</Botao>
          {temFiltro && <Botao variante="link" onClick={() => filtrar(SEM_FILTROS)}>Limpar</Botao>}
        </div>
      </div>

      {erro && !dados && <Mensagem>{erro}</Mensagem>}
      {!dados && !erro && <Mensagem>Carregando…</Mensagem>}
      {dados && dados.itens.length === 0 && <Mensagem>{temFiltro ? 'Nenhum orçamento encontrado com esses filtros.' : situacao === 'PENDENTE' ? 'Nenhum orçamento pendente.' : 'Nenhum orçamento aqui ainda.'}</Mensagem>}
      {dados && dados.itens.length > 0 && (
        <>
          <Tabela colunas={[{ titulo: 'Nº' }, { titulo: 'Instalador e cliente' }, { titulo: 'Total', alinhar: 'right' }, { titulo: 'Validade' }, { titulo: 'Situação' }, { titulo: '' }]} larguraMinima={680}>
            {dados.itens.map((o) => (
              <tr key={o.id} className="fc-linha" onClick={() => setAbertoId(o.id)} style={{ cursor: 'pointer' }} title="Ver itens e PDF">
                <Celula>
                  <strong>{o.numero}</strong> {o.teste && <Selo cor={cores.warning}>TESTE</Selo>}
                  <div style={{ fontSize: 12, color: cores.textMuted }}>{data(o.criadoEm)}</div>
                </Celula>
                <Celula>
                  {o.instalador ?? '—'}
                  {o.clienteNome && <div style={{ fontSize: 12, color: cores.textMuted }}>Cliente: {o.clienteNome}</div>}
                </Celula>
                <Celula alinhar="right"><span style={{ whiteSpace: 'nowrap' }}>{moeda(o.totalNota)}</span></Celula>
                <Celula>{venceu(o) ? <span style={{ color: cores.danger }}>Venceu {data(o.validoAte)}</span> : data(o.validoAte)}</Celula>
                <Celula><SeloSituacao o={o} /></Celula>
                <Celula alinhar="right">
                  {o.pronto && (
                    <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', whiteSpace: 'nowrap' }}>
                      {o.situacao !== 'CANCELADO' && pode('atendimento.responder') && <Botao variante="secundario" onClick={() => setEnviar(o)}>Enviar</Botao>}
                      {o.situacao === 'PENDENTE' && <Botao variante="secundario" disabled={mudando !== null} title="Marcar como atendido" onClick={() => mudarSituacao(o, 'ATENDIDO')}>Atendido</Botao>}
                    </div>
                  )}
                </Celula>
              </tr>
            ))}
          </Tabela>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-end', marginTop: 10, fontSize: 12, color: cores.textMuted }}>
            <span>{dados.total} orçamento(s) · página {pagina} de {paginas}</span>
            <Botao variante="secundario" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</Botao>
            <Botao variante="secundario" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>Próxima</Botao>
          </div>
        </>
      )}

      {deTeste && deTeste.itens.length > 0 && (
        <div style={{ marginTop: 20, padding: 12, borderRadius: 8, backgroundColor: cores.warning + '14', fontSize: 12, color: cores.textMain }}>
          <strong>Notas de teste no Sankhya</strong> (modo de teste, para o TI apagar depois de conferir): {deTeste.itens.map((o) => o.nunota).filter(Boolean).join(', ')}
          {deTeste.total > deTeste.itens.length && ` e mais ${deTeste.total - deTeste.itens.length}`}
        </div>
      )}

      {abertoId !== null && <DetalheOrcamento id={abertoId} ocupado={mudando !== null} aoFechar={() => setAbertoId(null)} aoEnviar={setEnviar} aoMudar={mudarSituacao} />}
      {enviar && <ModalEnviarOrcamento id={enviar.id} numero={enviar.numero} aoFechar={() => setEnviar(null)} />}
    </Painel>
  );
}

function DetalheOrcamento({ id, ocupado, aoFechar, aoEnviar, aoMudar }: { id: number; ocupado: boolean; aoFechar: () => void; aoEnviar: (o: Resumo) => void; aoMudar: (o: Resumo, nova: Situacao) => void }) {
  const { cores } = useUi();
  const { pode } = useSessao();
  const { dados: o, erro } = useDados<Detalhe>(`/api/orcamentos/${id}`);
  const linha = (rotulo: string, valor: React.ReactNode) => (
    <div style={{ display: 'flex', gap: 8, fontSize: 13, marginBottom: 4 }}>
      <span style={{ color: cores.textMuted, minWidth: 130 }}>{rotulo}</span>
      <span style={{ color: cores.textMain }}>{valor}</span>
    </div>
  );
  // Convertido ou cancelado no Sankhya: a marca manual não vale mais
  const podeMudar = o?.pronto && o.status !== 'CONVERTIDO';
  return (
    <Modal
      titulo={o ? `Orçamento nº ${o.numero}` : 'Orçamento'}
      subtitulo={o ? `${NOME_SITUACAO[o.situacao]}${o.teste ? ' · TESTE' : ''}` : undefined}
      aoFechar={aoFechar}
      largura={740}
      rodape={
        o && (
          <>
            {podeMudar && o.status === 'SALVO' && o.situacao !== 'CANCELADO' && <Botao variante="perigo" disabled={ocupado} onClick={() => aoMudar(o, 'CANCELADO')}>Cancelar orçamento</Botao>}
            {podeMudar && (o.situacao === 'PENDENTE' ? <Botao variante="secundario" disabled={ocupado} onClick={() => aoMudar(o, 'ATENDIDO')}>Marcar atendido</Botao> : <Botao variante="secundario" disabled={ocupado} onClick={() => aoMudar(o, 'PENDENTE')}>Voltar para pendentes</Botao>)}
            {o.arquivo && (
              <a href={`/api/arquivos/${o.arquivo.id}`} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
                <Botao variante="secundario">Abrir PDF</Botao>
              </a>
            )}
            {o.pronto && o.situacao !== 'CANCELADO' && pode('atendimento.responder') && <Botao onClick={() => aoEnviar(o)}>Enviar por mensagem</Botao>}
          </>
        )
      }
    >
      {erro && <Mensagem>{erro}</Mensagem>}
      {!o && !erro && <Mensagem>Carregando…</Mensagem>}
      {o && (
        <>
          {o.erro && <div role="alert" style={{ padding: 10, borderRadius: 8, backgroundColor: cores.danger + '14', color: cores.danger, fontSize: 13, marginBottom: 12 }}>Último erro ao gravar: {o.erro}</div>}
          {linha('Instalador', `${o.instalador ?? '—'}${o.codParc ? ` (parceiro ${o.codParc})` : ''}`)}
          {(o.clienteNome || o.clienteTelefone) && linha('Cliente', [o.clienteNome, o.clienteTelefone].filter(Boolean).join(' · '))}
          {linha('Feito em', `${data(o.criadoEm)}${o.criadoPor ? ` por ${o.criadoPor}` : o.status === 'SALVO' ? '' : ' pelo WhatsApp'}`)}
          {o.tabelaNome && linha('Tabela de preço', o.tabelaNome)}
          {linha('Válido até', data(o.validoAte))}
          {o.atendidoEm && linha('Atendido em', data(o.atendidoEm))}
          {o.codEmp && linha('Empresa (CODEMP)', o.codEmp)}
          <div style={{ marginTop: 12 }}>
            <Tabela colunas={[{ titulo: 'Produto' }, { titulo: 'Qtd.', alinhar: 'right' }, { titulo: 'Unitário', alinhar: 'right' }, { titulo: 'Total', alinhar: 'right' }]} larguraMinima={560}>
              {o.itens.map((i) => (
                <tr key={i.codProd}>
                  <Celula>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      <FotoProduto codigo={i.codProd} nome={i.descricao} lado={40} />
                      <div>
                        {i.descricao}
                        <div style={{ fontSize: 12, color: cores.textMuted }}>Cód. {i.codProd}</div>
                      </div>
                    </div>
                  </Celula>
                  <Celula alinhar="right">{quantidade(i.quantidade)}{i.unidade ? ` ${i.unidade}` : ''}</Celula>
                  <Celula alinhar="right">{moeda(i.precoUnitario)}</Celula>
                  <Celula alinhar="right">{moeda(i.total)}</Celula>
                </tr>
              ))}
            </Tabela>
          </div>
          <div className="fc-num" style={{ textAlign: 'right', fontSize: 16, fontWeight: 700, marginTop: 10, color: cores.textMain }}>Total: {moeda(o.totalNota)}</div>
        </>
      )}
    </Modal>
  );
}
