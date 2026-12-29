import React, { useState } from 'react';
import { api, useDados } from '../../lib/cliente';
import type { ProdutoErp } from '../../lib/erp/tipos';
import { Botao, Campo, Selecao, useUi } from '../ui';

// "Orçamento em montagem" da tela de Estoque: em nome de um instalador, gravado no Sankhya como pelo WhatsApp.

type Item = { codProd: number; descricao: string; unidade: string | null; quantidade: number };
type Carrinho = { id: number; itens: Item[] } | null;
type Instalador = { id: number; nome: string; codParc: number; testador: boolean };
type Gravado = { id: number; nunota: number; arquivoId: number | null };

/** Produto a incluir (vem do botão "+ Orçamento" da tabela) */
export type PedidoItem = { produto: ProdutoErp; chave: number };

export function PainelOrcamento({ pedido, aoFechar }: { pedido: PedidoItem | null; aoFechar: () => void }) {
  const { cores } = useUi();
  const [numero, setNumero] = useState<number | null>(null);
  const { dados, erro: erroLista } = useDados<{ instaladores: Instalador[] }>('/api/orcamentos/painel');
  // O carrinho vem à parte: se o instalador está montando pelo WhatsApp, o erro não some com a lista
  const doNumero = useDados<{ carrinho: Carrinho }>(numero ? `/api/orcamentos/painel?numero=${numero}` : null);
  const [quantidade, setQuantidade] = useState('1');
  const [cliente, setCliente] = useState({ nome: '', telefone: '' });
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [gravado, setGravado] = useState<Gravado | null>(null);
  const carrinho = doNumero.dados?.carrinho ?? null;
  const setCarrinho = (c: Carrinho) => doNumero.setDados((d) => ({ ...(d ?? {}), carrinho: c }));

  const enviar = async (corpo: Record<string, unknown>) => {
    if (!numero) return setErro('Escolha o instalador.');
    setOcupado(true);
    setErro(null);
    try {
      const r = await api<{ carrinho: Carrinho } & Partial<Gravado>>('/api/orcamentos/painel', { corpo: { numero, ...corpo } });
      if (corpo.acao === 'gravar') {
        setGravado(r as Gravado);
        setCarrinho(null);
      } else setCarrinho(r.carrinho);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const adicionar = () => {
    if (!pedido) return;
    const codProd = Number(pedido.produto.codigo);
    if (!Number.isInteger(codProd)) return setErro('Este produto não tem código numérico do Sankhya.');
    enviar({ acao: 'adicionar', item: { codProd, descricao: pedido.produto.nome, unidade: pedido.produto.unidade, quantidade: Number(quantidade.replace(',', '.')) } });
  };

  const gravar = () => {
    if (!carrinho?.itens.length) return;
    const resumo = carrinho.itens.map((i) => `• ${i.quantidade} ${i.unidade ?? ''} ${i.descricao}`).join('\n');
    if (!window.confirm(`Gravar este orçamento no Sankhya?\n\n${resumo}`)) return;
    enviar({ acao: 'gravar', cliente });
  };

  const instalador = dados?.instaladores.find((i) => i.id === numero);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ color: cores.textMain }}>Orçamento em montagem</strong>
        <Botao variante="link" onClick={aoFechar}>Fechar</Botao>
      </div>
      {erroLista && !dados && <p style={{ color: cores.danger, fontSize: 13 }}>{erroLista}</p>}
      <Selecao rotulo="Instalador" value={numero ?? ''} onChange={(e) => { setNumero(e.target.value ? Number(e.target.value) : null); setGravado(null); setErro(null); }}>
        <option value="">Escolha…</option>
        {dados?.instaladores.map((i) => (
          <option key={i.id} value={i.id}>{i.nome} (parceiro {i.codParc}){i.testador ? ' · testador' : ''}</option>
        ))}
      </Selecao>
      {dados && dados.instaladores.length === 0 && <p style={{ fontSize: 12, color: cores.textMuted, margin: 0 }}>Nenhum número autorizado com código de parceiro (CODPARC).</p>}

      {doNumero.erro && <div role="alert" style={{ padding: 10, borderRadius: 8, backgroundColor: cores.warning + '1F', color: cores.textMain, fontSize: 13 }}>{doNumero.erro}</div>}
      {pedido && numero && !doNumero.erro && (
        <div style={{ border: `1px dashed ${cores.border}`, borderRadius: 8, padding: 10 }}>
          <div style={{ fontSize: 13, color: cores.textMain, marginBottom: 6 }}>{pedido.produto.codigo} — {pedido.produto.nome}</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ width: 110 }}>
              <Campo aria-label="Quantidade" inputMode="decimal" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && adicionar()} />
            </div>
            <Botao onClick={adicionar} disabled={ocupado}>Adicionar</Botao>
          </div>
        </div>
      )}

      {carrinho && carrinho.itens.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: 13 }}>
          {carrinho.itens.map((i) => (
            <li key={i.codProd} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: `1px solid ${cores.border}`, color: cores.textMain }}>
              <span>{i.quantidade.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} {i.unidade ?? ''} · {i.descricao}</span>
              <button type="button" aria-label={`Remover ${i.descricao}`} disabled={ocupado} onClick={() => enviar({ acao: 'remover', codProd: i.codProd })} style={{ border: 'none', background: 'none', color: cores.danger, cursor: 'pointer' }}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {numero && !carrinho && !gravado && <p style={{ fontSize: 12, color: cores.textMuted, margin: 0 }}>Use “+ Orçamento” na tabela para incluir produtos.</p>}

      {carrinho && carrinho.itens.length > 0 && (
        <>
          <Campo rotulo="Cliente (opcional)" value={cliente.nome} onChange={(e) => setCliente({ ...cliente, nome: e.target.value })} />
          <Campo rotulo="Telefone do cliente (opcional)" value={cliente.telefone} onChange={(e) => setCliente({ ...cliente, telefone: e.target.value })} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Botao onClick={gravar} disabled={ocupado}>{ocupado ? 'Aguarde…' : 'Gravar no Sankhya'}</Botao>
            <Botao variante="secundario" disabled={ocupado} onClick={() => window.confirm('Cancelar este orçamento?') && enviar({ acao: 'cancelar' })}>Cancelar orçamento</Botao>
          </div>
          <p style={{ fontSize: 11, color: cores.textMuted, margin: 0 }}>Os preços são calculados pelo Sankhya na gravação (tabela do parceiro {instalador?.codParc}).</p>
        </>
      )}

      {erro && <div role="alert" style={{ padding: 10, borderRadius: 8, backgroundColor: cores.danger + '14', color: cores.danger, fontSize: 13 }}>{erro}</div>}
      {gravado && (
        <div style={{ padding: 10, borderRadius: 8, backgroundColor: cores.success + '14', color: cores.textMain, fontSize: 13 }}>
          Orçamento nº {gravado.nunota} gravado.{' '}
          {gravado.arquivoId ? (
            <a href={`/api/arquivos/${gravado.arquivoId}`} target="_blank" rel="noreferrer" style={{ color: cores.accentTexto }}>Abrir PDF</a>
          ) : (
            'O PDF não foi gerado; veja em Orçamentos.'
          )}
        </div>
      )}
    </div>
  );
}
