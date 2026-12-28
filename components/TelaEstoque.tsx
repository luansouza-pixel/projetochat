import React, { useState } from 'react';
import { api } from '../lib/cliente';
import type { ProdutoErp, TabelaPreco } from '../lib/erp/tipos';
import { lembrarBusca } from '../lib/historicoBusca';
import { TabelaProdutos } from './config/ConfigErp';
import { PainelOrcamento, type PedidoItem } from './estoque/PainelOrcamento';
import { useSessao } from './Sessao';
import { Botao, Campo, Mensagem, Modal, Painel, Selecao, useUi } from './ui';

/** Últimas buscas guardadas no navegador; corrompido ou fora do navegador = vazio */
function lerHistorico(chave: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const salvo = JSON.parse(localStorage.getItem(chave) ?? '[]');
    return Array.isArray(salvo) ? salvo.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

type Resposta = { produtos: ProdutoErp[]; total: number; totalParcial: boolean; tabelas: TabelaPreco[]; doCache: boolean };

// Consulta ao vivo no ERP para a equipe: código ou nome → quantidade disponível (total ou por filial) e preço em cada tabela.
// Quem vê orçamentos monta um orçamento em nome de um instalador direto daqui.
export function TelaEstoque() {
  const { cores, isMobile } = useUi();
  const { sessao, pode } = useSessao();
  const chaveHistorico = `futurechat:buscas:${sessao.usuario.id}`;
  const [busca, setBusca] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultado, setResultado] = useState<(Resposta & { termo: string }) | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filial, setFilial] = useState('');
  const [historico, setHistorico] = useState<string[]>(() => lerHistorico(chaveHistorico));
  const [painelAberto, setPainelAberto] = useState(false);
  const [pedido, setPedido] = useState<PedidoItem | null>(null);
  const podeOrcar = pode('orcamentos.ver');

  const buscar = async (texto = busca) => {
    const termo = texto.trim();
    if (!termo) return;
    setBusca(termo);
    setBuscando(true);
    setErro(null);
    try {
      const r = await api<Resposta>(`/api/erp/produtos?lista=completa&busca=${encodeURIComponent(termo)}`);
      setResultado({ ...r, termo });
      const novo = lembrarBusca(historico, termo);
      setHistorico(novo);
      localStorage.setItem(chaveHistorico, JSON.stringify(novo));
    } catch (e) {
      setResultado(null);
      setErro((e as Error).message);
    } finally {
      setBuscando(false);
    }
  };

  const filiais = resultado ? [...new Map(resultado.produtos.flatMap((p) => p.estoquePorFilial ?? []).map((f) => [f.codigo, f.nome])).entries()].sort((a, b) => Number(a[0]) - Number(b[0])) : [];
  const filialValida = filiais.some(([c]) => c === filial) ? filial : '';

  const incluir = (produto: ProdutoErp) => {
    setPedido({ produto, chave: Date.now() });
    setPainelAberto(true);
  };

  const painel = painelAberto && <PainelOrcamento key="painel" pedido={pedido} aoFechar={() => setPainelAberto(false)} />;

  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <Painel titulo="Estoque e preços" subtitulo="Consulta direto no ERP: quantidade disponível e o preço em cada tabela.">
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', maxWidth: 640 }}>
            <div style={{ flex: 1 }}>
              <Campo aria-label="Código ou nome do produto" placeholder="Código ou parte do nome do produto" value={busca} autoFocus onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && buscar()} />
            </div>
            <Botao onClick={() => buscar()} disabled={buscando || !busca.trim()}>{buscando ? 'Buscando…' : 'Buscar'}</Botao>
          </div>
          {historico.length > 0 && (
            <div aria-label="Últimas buscas" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '-4px 0 12px', alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: cores.textMuted }}>Últimas:</span>
              {historico.map((h) => (
                <button key={h} type="button" onClick={() => buscar(h)} disabled={buscando} style={{ border: `1px solid ${cores.border}`, background: 'none', borderRadius: 99, padding: '2px 10px', fontSize: 12, color: cores.textMain, cursor: 'pointer' }}>
                  {h}
                </button>
              ))}
            </div>
          )}
          {erro && <div role="alert" style={{ padding: 12, borderRadius: 8, backgroundColor: cores.danger + '14', color: cores.danger, fontSize: 13 }}>{erro}</div>}
          {resultado && resultado.produtos.length === 0 && <Mensagem>Nenhum produto encontrado para “{resultado.termo}”.</Mensagem>}
          {resultado && resultado.produtos.length > 0 && (
            <>
              {filiais.length > 1 && (
                <div style={{ maxWidth: 260 }}>
                  <Selecao rotulo="Filial" value={filialValida} onChange={(e) => setFilial(e.target.value)}>
                    <option value="">Todas</option>
                    {filiais.map(([codigo, nome]) => (
                      <option key={codigo} value={codigo}>{nome}</option>
                    ))}
                  </Selecao>
                </div>
              )}
              <p style={{ fontSize: 12, color: cores.textMuted, margin: '0 0 8px' }}>
                {resultado.total > resultado.produtos.length
                  ? `Mostrando ${resultado.produtos.length} de ${resultado.totalParcial ? 'mais de ' : ''}${resultado.total} produtos, com saldo primeiro. Digite mais do nome para refinar.`
                  : `${resultado.total} ${resultado.total === 1 ? 'produto encontrado' : 'produtos encontrados'}.`}
              </p>
              <TabelaProdutos
                produtos={resultado.produtos}
                tabelas={resultado.tabelas}
                filial={filialValida || undefined}
                porFilial={!filialValida && filiais.length > 1}
                acao={podeOrcar ? (p) => <Botao variante="secundario" onClick={() => incluir(p)}>+ Orçamento</Botao> : undefined}
              />
              {resultado.doCache && <p style={{ fontSize: 11, color: cores.textMuted, marginTop: 8 }}>Resultado de uma consulta feita há poucos minutos (guardado para não sobrecarregar o ERP).</p>}
            </>
          )}
          {podeOrcar && !painelAberto && (
            <Botao variante="link" onClick={() => setPainelAberto(true)}>Ver orçamento em montagem</Botao>
          )}
        </Painel>
      </div>
      {painelAberto && !isMobile && (
        <div style={{ width: 340, flexShrink: 0, backgroundColor: cores.bgPanel, border: `1px solid ${cores.border}`, borderRadius: 12, padding: 16, position: 'sticky', top: 0 }}>{painel}</div>
      )}
      {painelAberto && isMobile && (
        <Modal titulo="Orçamento" aoFechar={() => setPainelAberto(false)}>
          {painel}
        </Modal>
      )}
    </div>
  );
}
