import React, { useEffect, useState } from 'react';
import { copiarTexto, useDados } from '../lib/cliente';
import { formatarMoeda, formatarQuantidade } from '../lib/erp/mapear';
import type { ProdutoErp, TabelaPreco } from '../lib/erp/tipos';
import { baixarFotoProduto, FotoProduto } from './FotoProduto';
import { Icones } from './Icones';
import { useUi } from './ui';

// Consulta rápida ao ERP por cima da tela.
// - Ctrl + K (qualquer tela): todas as tabelas de preço, uso interno; Enter copia o código.
// - Botão Produto do chat (conversaId): preço da tabela do cliente; Enter leva o texto e a foto para o campo de mensagem.

type Linha = { codigo: string; nome: string; unidade: string | null; estoque: number | null; precos: { nome: string; valor: number | null }[]; texto: string };
type RespostaErp = { produtos: ProdutoErp[]; tabelas: TabelaPreco[]; total: number };
type RespostaConversa = { produtos: (Omit<Linha, 'precos'> & { preco: number | null })[]; tabela: string | null; total: number };

/** Curto demais traria o catálogo inteiro do ERP */
const buscavel = (t: string) => t.length >= 3 || /^\d{2,}$/.test(t);

export function ConsultaProdutos({ conversaId, aoInserir, aoFechar }: { conversaId?: number; aoInserir?: (texto: string, foto: File | null) => void; aoFechar: () => void }) {
  const { cores, isMobile, avisar } = useUi();
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const [marcado, setMarcado] = useState(0);
  const [inserindo, setInserindo] = useState(false);

  // Ao fechar, o foco volta para onde o atendente estava
  const [focoAnterior] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(
    () => () => {
      if (document.activeElement === document.body) focoAnterior?.focus();
    },
    [focoAnterior],
  );

  // consulta 450 ms depois da última tecla, para não sobrecarregar o ERP
  useEffect(() => {
    const t = setTimeout(() => {
      setTermo(busca.trim());
      setMarcado(0);
    }, 450);
    return () => clearTimeout(t);
  }, [busca]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aoFechar]);

  const naConversa = conversaId !== undefined;
  const q = encodeURIComponent(termo);
  const url = !buscavel(termo) ? null : naConversa ? `/api/conversas/${conversaId}/produtos?busca=${q}` : `/api/erp/produtos?lista=completa&busca=${q}`;
  const { dados, erro, carregando } = useDados<RespostaErp | RespostaConversa>(url);

  let linhas: Linha[] = [];
  if (dados && 'tabelas' in dados) {
    linhas = dados.produtos.map((p) => ({ codigo: p.codigo, nome: p.nome, unidade: p.unidade, estoque: p.estoque, texto: p.codigo, precos: dados.tabelas.map((t) => ({ nome: t.nome, valor: p.precos[t.codigo] ?? null })) }));
  } else if (dados) {
    linhas = dados.produtos.map((p) => ({ ...p, precos: dados.tabela ? [{ nome: dados.tabela, valor: p.preco }] : [] }));
  }

  const escolher = async (linha: Linha | undefined) => {
    if (!linha || inserindo) return;
    if (aoInserir) {
      // A foto vem junto com o texto: chegando depois, poderia sair sozinha numa mensagem já enviada
      setInserindo(true);
      aoInserir(linha.texto, await baixarFotoProduto(linha.codigo));
      aoFechar();
    } else if (await copiarTexto(linha.codigo)) avisar(`Código ${linha.codigo} copiado.`, 'ok');
    else avisar('Não foi possível copiar.');
  };

  const teclas = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (linhas.length) setMarcado((m) => (m + (e.key === 'ArrowDown' ? 1 : -1) + linhas.length) % linhas.length);
    } else if (e.key === 'Enter') {
      // sem isto o Enter ainda valeria no campo de mensagem, que recebe o foco, e criaria uma linha vazia
      e.preventDefault();
      if (busca.trim() === termo) escolher(linhas[marcado]);
    }
  };

  const aviso = (texto: string, cor = cores.textMuted) => <p role="status" style={{ margin: 0, padding: '22px 18px', fontSize: 13, color: cor, textAlign: 'center' }}>{texto}</p>;

  return (
    <div onMouseDown={(e) => e.target === e.currentTarget && aoFechar()} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.45)', zIndex: 998, display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: isMobile ? 10 : '10vh 16px 16px' }}>
      <div role="dialog" aria-modal="true" aria-label={naConversa ? 'Anexar produto à conversa' : 'Consulta rápida de produtos'} style={{ width: '100%', maxWidth: 640, maxHeight: '76vh', display: 'flex', flexDirection: 'column', backgroundColor: cores.bgPanel, border: `1px solid ${cores.border}`, borderRadius: 14, boxShadow: 'var(--sombra-flutuante)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: `1px solid ${cores.border}` }}>
          <span style={{ color: cores.bot, display: 'flex' }}>{Icones.cuboIa}</span>
          <input
            autoFocus
            aria-label="Código, nome ou saldo do produto"
            value={busca}
            maxLength={100}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={teclas}
            placeholder="Código ou nome do produto"
            style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', backgroundColor: 'transparent', color: cores.textMain, fontSize: 16 }}
          />
          <button type="button" onClick={aoFechar} aria-label="Fechar consulta" className="fc-tecla" style={{ cursor: 'pointer' }}>Esc</button>
        </div>
        <div role="listbox" aria-label="Produtos encontrados" style={{ overflowY: 'auto', flex: 1 }}>
          {!url && aviso('Digite o código ou pelo menos 3 letras do nome.')}
          {url && carregando && aviso('Consultando o ERP…')}
          {erro && aviso(erro, cores.danger)}
          {dados && linhas.length === 0 && aviso(`Nenhum produto encontrado para “${termo}”.`)}
          {linhas.map((l, i) => (
            <div
              key={l.codigo}
              role="option"
              aria-selected={i === marcado}
              ref={i === marcado ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              onClick={() => escolher(l)}
              className="fc-linha"
              style={{ padding: '10px 16px', borderBottom: `1px solid ${cores.border}`, cursor: 'pointer', display: 'flex', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <FotoProduto codigo={l.codigo} nome={l.nome} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13, color: cores.textMain }}>{l.nome}</div>
                <div className="fc-num" style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', fontSize: 12, color: cores.textMuted, marginTop: 2 }}>
                  <span>Cód. {l.codigo}</span>
                  {l.precos.filter((p) => p.valor !== null).map((p) => (
                    <span key={p.nome}>{p.nome} <strong style={{ fontWeight: 600, color: cores.textMain }}>{formatarMoeda(p.valor!)}</strong></span>
                  ))}
                </div>
              </div>
              <div className="fc-num" style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 600, fontSize: 13, color: l.estoque === null ? cores.textMuted : l.estoque > 0 ? cores.success : cores.danger }}>
                {l.estoque === null ? 'Consulte' : l.estoque > 0 ? `${formatarQuantidade(l.estoque)} ${l.unidade ?? ''}` : 'Sem saldo'}
              </div>
            </div>
          ))}
        </div>
        <div style={{ padding: '8px 16px', borderTop: `1px solid ${cores.border}`, backgroundColor: cores.bgScreen, fontSize: 11, color: cores.textMuted, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{naConversa ? inserindo ? 'Pegando a foto…' : '↑ ↓ para escolher, Enter põe texto e foto no campo de mensagem' : '↑ ↓ para escolher, Enter copia o código'}</span>
          {dados && dados.total > linhas.length && <span>Mostrando {linhas.length} de {dados.total}</span>}
          {naConversa && dados && 'tabela' in dados && !dados.tabela && <span>Sem preço: cliente sem filial com estado no cadastro</span>}
        </div>
      </div>
    </div>
  );
}
