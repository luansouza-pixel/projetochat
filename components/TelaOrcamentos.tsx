import React, { useState } from 'react';
import { api, useDados } from '../lib/cliente';
import { useSessao } from './Sessao';
import { Botao, Campo, Celula, Mensagem, Modal, Painel, Selecao, Selo, Tabela, useUi } from './ui';

// Orçamentos feitos pelo WhatsApp (gravados no Sankhya): filtros, lista e detalhe com itens e o PDF.

type Status = 'RASCUNHO' | 'ENVIANDO' | 'ENVIADO' | 'ERRO' | 'CONVERTIDO' | 'EXPIRADO' | 'CANCELADO';
type Resumo = { id: number; nunota: number | null; status: Status; teste: boolean; instalador: string | null; clienteNome: string | null; totalNota: number | null; criadoEm: string; validoAte: string | null };
type Lista = { itens: Resumo[]; total: number; pagina: number; porPagina: number };
type Detalhe = Resumo & {
  telefoneInstalador: string | null;
  codParc: number | null;
  codEmp: number | null;
  clienteTelefone: string | null;
  totalProdutos: number | null;
  enviadoEm: string | null;
  conversaId: number | null;
  erro: string | null;
  arquivo: { id: number; nome: string } | null;
  itens: { codProd: number; descricao: string; unidade: string | null; quantidade: number; precoUnitario: number | null; total: number | null }[];
};

const NOMES_STATUS: Record<Status, string> = {
  RASCUNHO: 'Em montagem',
  ENVIANDO: 'Gravando',
  ENVIADO: 'Enviado',
  ERRO: 'Com erro',
  CONVERTIDO: 'Convertido',
  EXPIRADO: 'Expirado',
  CANCELADO: 'Cancelado',
};

const moeda = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const data = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');
const quantidade = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

type Filtros = { status: string; instalador: string; cliente: string; de: string; ate: string; teste: boolean };
const FILTROS_VAZIOS: Filtros = { status: '', instalador: '', cliente: '', de: '', ate: '', teste: false };
type ResumoMes = { enviados: number; comErro: number; emMontagem: number; totalEnviado: number };

function urlDaLista(f: Filtros, pagina: number) {
  const q = new URLSearchParams();
  if (f.status) q.set('status', f.status);
  if (f.instalador.trim()) q.set('instalador', f.instalador.trim());
  if (f.cliente.trim()) q.set('cliente', f.cliente.trim());
  if (f.de) q.set('de', f.de);
  if (f.ate) q.set('ate', f.ate);
  if (f.teste) q.set('teste', '1');
  q.set('pagina', String(pagina));
  return `/api/orcamentos?${q}`;
}

export function TelaOrcamentos() {
  const { cores, isMobile } = useUi();
  const [edicao, setEdicao] = useState<Filtros>(FILTROS_VAZIOS);
  const [aplicados, setAplicados] = useState<Filtros>(FILTROS_VAZIOS);
  const [pagina, setPagina] = useState(1);
  const [abertoId, setAbertoId] = useState<number | null>(null);
  const { dados, erro } = useDados<Lista>(urlDaLista(aplicados, pagina));
  const { dados: resumo } = useDados<ResumoMes>('/api/orcamentos/resumo', 30000);
  const { dados: deTeste } = useDados<Lista>(urlDaLista({ ...FILTROS_VAZIOS, status: 'ENVIADO', teste: true }, 1));

  const filtrar = () => {
    setAplicados(edicao);
    setPagina(1);
  };
  const paginas = dados ? Math.max(1, Math.ceil(dados.total / dados.porPagina)) : 1;
  const corStatus = (s: Status) => (s === 'ENVIADO' || s === 'CONVERTIDO' ? cores.success : s === 'ERRO' ? cores.danger : s === 'ENVIANDO' || s === 'RASCUNHO' ? cores.warning : cores.textMuted);

  return (
    <Painel titulo="Orçamentos" subtitulo="Feitos pelos instaladores no WhatsApp e gravados no Sankhya. Preços e totais são os calculados pelo Sankhya.">
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 18 }}>
        {(
          [
            ['Enviados no mês', resumo ? String(resumo.enviados) : '—', cores.success],
            ['Com erro', resumo ? String(resumo.comErro) : '—', cores.danger],
            ['Em montagem', resumo ? String(resumo.emMontagem) : '—', cores.warning],
            ['Total enviado', resumo ? moeda(resumo.totalEnviado) : '—', cores.accent],
          ] as const
        ).map(([rotulo, valor, cor]) => (
          <div key={rotulo} style={{ border: `1px solid ${cores.border}`, borderLeft: `3px solid ${cor}`, borderRadius: 10, padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: cores.textMuted, fontWeight: 600 }}>{rotulo}</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: cores.textMain, marginTop: 2 }}>{valor}</div>
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 6 }}>
        <Selecao rotulo="Situação" value={edicao.status} onChange={(e) => setEdicao({ ...edicao, status: e.target.value })}>
          <option value="">Todas (menos em montagem)</option>
          {(Object.keys(NOMES_STATUS) as Status[]).map((s) => (
            <option key={s} value={s}>{NOMES_STATUS[s]}</option>
          ))}
        </Selecao>
        <Campo rotulo="Instalador" placeholder="Parte do nome" value={edicao.instalador} onChange={(e) => setEdicao({ ...edicao, instalador: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && filtrar()} />
        <Campo rotulo="Cliente" placeholder="Parte do nome" value={edicao.cliente} onChange={(e) => setEdicao({ ...edicao, cliente: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && filtrar()} />
        <Campo rotulo="De" type="date" value={edicao.de} onChange={(e) => setEdicao({ ...edicao, de: e.target.value })} />
        <Campo rotulo="Até" type="date" value={edicao.ate} onChange={(e) => setEdicao({ ...edicao, ate: e.target.value })} />
        <div style={{ marginBottom: 12 }}>
          <Botao onClick={filtrar}>Filtrar</Botao>
        </div>
      </div>

      {erro && !dados && <Mensagem>{erro}</Mensagem>}
      {!dados && !erro && <Mensagem>Carregando…</Mensagem>}
      {dados && dados.itens.length === 0 && <Mensagem>Nenhum orçamento encontrado com esses filtros.</Mensagem>}
      {dados && dados.itens.length > 0 && (
        <>
          <Tabela colunas={[{ titulo: 'Nº (Sankhya)' }, { titulo: 'Data' }, { titulo: 'Instalador' }, { titulo: 'Cliente' }, { titulo: 'Total', alinhar: 'right' }, { titulo: 'Validade' }, { titulo: 'Situação' }]} larguraMinima={760}>
            {dados.itens.map((o) => (
              <tr key={o.id} onClick={() => setAbertoId(o.id)} style={{ cursor: 'pointer' }} title="Ver itens e PDF">
                <Celula>
                  <strong>{o.nunota ?? `#${o.id}`}</strong> {o.teste && <Selo cor={cores.warning}>TESTE</Selo>}
                </Celula>
                <Celula>{data(o.criadoEm)}</Celula>
                <Celula>{o.instalador ?? '—'}</Celula>
                <Celula>{o.clienteNome ?? '—'}</Celula>
                <Celula alinhar="right">{moeda(o.totalNota)}</Celula>
                <Celula>{data(o.validoAte)}</Celula>
                <Celula>
                  <Selo cor={corStatus(o.status)}>{NOMES_STATUS[o.status]}</Selo>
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

      {abertoId !== null && <DetalheOrcamento id={abertoId} aoFechar={() => setAbertoId(null)} />}
    </Painel>
  );
}

function DetalheOrcamento({ id, aoFechar }: { id: number; aoFechar: () => void }) {
  const { cores, avisar } = useUi();
  const { pode } = useSessao();
  const { dados: o, erro } = useDados<Detalhe>(`/api/orcamentos/${id}`);
  const [reenviando, setReenviando] = useState(false);
  const motivoSemReenvio = !o
    ? ''
    : o.status !== 'ENVIADO'
      ? 'Só orçamentos enviados podem ser reenviados.'
      : !o.conversaId
        ? 'Feito pelo painel: não há conversa de WhatsApp para reenviar.'
        : !o.arquivo
          ? 'Orçamento sem PDF.'
          : !pode('atendimento.responder')
            ? 'Você não tem permissão para enviar mensagens.'
            : '';
  const reenviar = async () => {
    setReenviando(true);
    try {
      await api(`/api/orcamentos/${id}/reenviar`, { corpo: {} });
      avisar('PDF na fila de envio.', 'ok');
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setReenviando(false);
    }
  };
  const linha = (rotulo: string, valor: React.ReactNode) => (
    <div style={{ display: 'flex', gap: 8, fontSize: 13, marginBottom: 4 }}>
      <span style={{ color: cores.textMuted, minWidth: 130 }}>{rotulo}</span>
      <span style={{ color: cores.textMain }}>{valor}</span>
    </div>
  );
  return (
    <Modal
      titulo={o ? `Orçamento ${o.nunota ? `nº ${o.nunota}` : `#${o.id}`}` : 'Orçamento'}
      subtitulo={o ? `${NOMES_STATUS[o.status]}${o.teste ? ' · TESTE' : ''}` : undefined}
      aoFechar={aoFechar}
      largura={720}
      rodape={
        <>
          {o?.arquivo && (
            <a href={`/api/arquivos/${o.arquivo.id}`} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
              <Botao>Abrir PDF</Botao>
            </a>
          )}
          {o && (
            <Botao variante="secundario" onClick={reenviar} disabled={reenviando || Boolean(motivoSemReenvio)} title={motivoSemReenvio || undefined}>
              {reenviando ? 'Reenviando…' : 'Reenviar PDF ao instalador'}
            </Botao>
          )}
          <Botao variante="secundario" onClick={aoFechar}>Fechar</Botao>
        </>
      }
    >
      {erro && <Mensagem>{erro}</Mensagem>}
      {!o && !erro && <Mensagem>Carregando…</Mensagem>}
      {o && (
        <>
          {o.erro && <div role="alert" style={{ padding: 10, borderRadius: 8, backgroundColor: cores.danger + '14', color: cores.danger, fontSize: 13, marginBottom: 12 }}>Último erro ao gravar: {o.erro}</div>}
          {linha('Instalador', `${o.instalador ?? '—'}${o.codParc ? ` (parceiro ${o.codParc})` : ''}`)}
          {linha('Cliente', `${o.clienteNome ?? '—'}${o.clienteTelefone ? ` · ${o.clienteTelefone}` : ''}`)}
          {linha('Criado em', data(o.criadoEm))}
          {linha('Enviado em', data(o.enviadoEm))}
          {linha('Válido até', data(o.validoAte))}
          {o.codEmp && linha('Empresa (CODEMP)', o.codEmp)}
          <div style={{ marginTop: 12 }}>
            <Tabela colunas={[{ titulo: 'Código' }, { titulo: 'Descrição' }, { titulo: 'Qtd.', alinhar: 'right' }, { titulo: 'Unitário', alinhar: 'right' }, { titulo: 'Total', alinhar: 'right' }]} larguraMinima={560}>
              {o.itens.map((i) => (
                <tr key={i.codProd}>
                  <Celula>{i.codProd}</Celula>
                  <Celula>{i.descricao}</Celula>
                  <Celula alinhar="right">{quantidade(i.quantidade)}{i.unidade ? ` ${i.unidade}` : ''}</Celula>
                  <Celula alinhar="right">{moeda(i.precoUnitario)}</Celula>
                  <Celula alinhar="right">{moeda(i.total)}</Celula>
                </tr>
              ))}
            </Tabela>
          </div>
          <div style={{ textAlign: 'right', fontSize: 15, fontWeight: 700, marginTop: 10, color: cores.textMain }}>Total: {moeda(o.totalNota)}</div>
          {motivoSemReenvio && <p style={{ fontSize: 11, color: cores.textMuted, textAlign: 'right', margin: '6px 0 0' }}>Reenviar PDF: {motivoSemReenvio}</p>}
        </>
      )}
    </Modal>
  );
}
