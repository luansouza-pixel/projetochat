import React, { useState } from 'react';
import { api } from '../lib/cliente';
import type { ProdutoErp, TabelaPreco } from '../lib/erp/tipos';
import { TabelaProdutos } from './config/ConfigErp';
import { Botao, Campo, Mensagem, Painel, useUi } from './ui';

type Resposta = { produtos: ProdutoErp[]; tabelas: TabelaPreco[]; doCache: boolean };

// Consulta ao vivo no ERP para a equipe: código ou nome → quantidade disponível e preço em cada tabela.
export function TelaEstoque() {
  const { cores } = useUi();
  const [busca, setBusca] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultado, setResultado] = useState<(Resposta & { termo: string }) | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const buscar = async () => {
    const termo = busca.trim();
    if (!termo) return;
    setBuscando(true);
    setErro(null);
    try {
      const r = await api<Resposta>(`/api/erp/produtos?busca=${encodeURIComponent(termo)}`);
      setResultado({ ...r, termo });
    } catch (e) {
      setResultado(null);
      setErro((e as Error).message);
    } finally {
      setBuscando(false);
    }
  };

  return (
    <Painel titulo="Estoque e preços" subtitulo="Consulta direto no ERP: quantidade disponível e o preço em cada tabela.">
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', maxWidth: 640 }}>
        <div style={{ flex: 1 }}>
          <Campo aria-label="Código ou nome do produto" placeholder="Código ou parte do nome do produto" value={busca} autoFocus onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && buscar()} />
        </div>
        <Botao onClick={buscar} disabled={buscando || !busca.trim()}>{buscando ? 'Buscando…' : 'Buscar'}</Botao>
      </div>
      {erro && <div role="alert" style={{ padding: 12, borderRadius: 8, backgroundColor: cores.danger + '14', color: cores.danger, fontSize: 13 }}>{erro}</div>}
      {resultado && resultado.produtos.length === 0 && <Mensagem>Nenhum produto encontrado para “{resultado.termo}”.</Mensagem>}
      {resultado && resultado.produtos.length > 0 && (
        <>
          <TabelaProdutos produtos={resultado.produtos} tabelas={resultado.tabelas} />
          {resultado.doCache && <p style={{ fontSize: 11, color: cores.textMuted, marginTop: 8 }}>Resultado de uma consulta feita há poucos minutos (guardado para não sobrecarregar o ERP).</p>}
        </>
      )}
    </Painel>
  );
}
