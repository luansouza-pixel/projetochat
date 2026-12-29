import React, { useEffect, useRef, useState } from 'react';
import { historicoParaEnvio } from '../../lib/assistente/historico';
import { api } from '../../lib/cliente';
import type { ProdutoErp, TabelaPreco } from '../../lib/erp/tipos';
import { TabelaProdutos } from '../config/ConfigErp';
import { Icones } from '../Icones';
import { Botao, Selo, useUi } from '../ui';

// Assistente de produtos (Mensagens): a equipe pergunta em texto livre e ele consulta estoque e preço no ERP.
// A conversa fica só nesta tela; o servidor não grava nada.

type Balao = { papel: 'usuario' | 'assistente'; texto: string; produtos?: ProdutoErp[]; tabelas?: TabelaPreco[]; modo?: 'ia' | 'simples'; aviso?: boolean };
type Resposta = { texto: string; produtos: ProdutoErp[]; tabelas: TabelaPreco[]; modo: 'ia' | 'simples' };

const BOAS_VINDAS = 'Olá! Me diga o código ou o nome do produto e eu consulto estoque e preço no ERP.';

export function AssistenteProdutos({ aoVoltar }: { aoVoltar: () => void }) {
  const { cores, isMobile } = useUi();
  const [baloes, setBaloes] = useState<Balao[]>([]);
  const [texto, setTexto] = useState('');
  const [aguardando, setAguardando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [baloes.length, aguardando]);

  const enviar = async () => {
    const pergunta = texto.trim();
    if (!pergunta || aguardando) return;
    const novos: Balao[] = [...baloes, { papel: 'usuario', texto: pergunta }];
    setBaloes(novos);
    setTexto('');
    setAguardando(true);
    try {
      const r = await api<Resposta>('/api/assistente', { corpo: { historico: historicoParaEnvio(novos) } });
      setBaloes((atual) => [...atual, { papel: 'assistente', texto: r.texto, produtos: r.produtos, tabelas: r.tabelas, modo: r.modo }]);
    } catch (e) {
      setBaloes((atual) => [...atual, { papel: 'assistente', texto: (e as Error).message, aviso: true }]);
    } finally {
      setAguardando(false);
    }
  };

  const balao = (b: Balao, i: number) => {
    const meu = b.papel === 'usuario';
    return (
      <div key={i} style={{ display: 'flex', justifyContent: meu ? 'flex-end' : 'flex-start', marginBottom: 10 }}>
        <div
          style={{
            maxWidth: b.produtos?.length ? '100%' : '75%',
            padding: '9px 13px',
            borderRadius: 12,
            backgroundColor: meu ? cores.accent : b.aviso ? cores.danger + '14' : cores.bgPanel,
            color: meu ? '#FFF' : b.aviso ? cores.danger : cores.textMain,
            border: meu ? 'none' : `1px solid ${cores.border}`,
            fontSize: 14,
            whiteSpace: 'pre-wrap',
            minWidth: 0,
          }}
        >
          {b.texto}
          {b.modo === 'simples' && (
            <span style={{ marginLeft: 6 }}>
              <Selo cor={cores.warning}>modo simples</Selo>
            </span>
          )}
          {b.produtos && b.produtos.length > 0 && (
            <div style={{ marginTop: 8, overflowX: 'auto' }}>
              <TabelaProdutos produtos={b.produtos} tabelas={b.tabelas ?? []} />
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: cores.bgScreen, minWidth: 0 }}>
      <div style={{ minHeight: 60, padding: isMobile ? '0 12px' : '0 20px', borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {isMobile && (
            <button type="button" aria-label="Voltar" onClick={aoVoltar} style={{ background: 'none', border: 'none', color: cores.accentTexto, cursor: 'pointer', display: 'flex', padding: 4 }}>
              {Icones.voltar}
            </button>
          )}
          <span style={{ width: 36, height: 36, flexShrink: 0, borderRadius: 9, backgroundColor: cores.accent, color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{Icones.cuboIa}</span>
          <div>
            <div style={{ fontWeight: 700, color: cores.textMain, fontSize: 15 }}>Assistente de produtos</div>
            <div style={{ fontSize: 12, color: cores.textMuted }}>{isMobile ? 'A conversa não é gravada' : 'IA que consulta estoque e preço no ERP · a conversa não é gravada'}</div>
          </div>
        </div>
        {baloes.length > 0 && (
          <Botao variante="link" onClick={() => setBaloes([])} disabled={aguardando}>Limpar conversa</Botao>
        )}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: isMobile ? 12 : 20 }}>
        {balao({ papel: 'assistente', texto: BOAS_VINDAS }, -1)}
        {baloes.map(balao)}
        {aguardando && <div style={{ fontSize: 12, color: cores.textMuted, fontStyle: 'italic' }}>digitando…</div>}
        <div ref={fimRef} />
      </div>

      <div style={{ padding: isMobile ? 10 : 14, borderTop: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, display: 'flex', gap: 8 }}>
        <input
          aria-label="Pergunta para o assistente"
          value={texto}
          maxLength={500}
          disabled={aguardando}
          placeholder="Ex.: tem cabo pp 2x1,5? / preço do 10234"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && enviar()}
          style={{ flex: 1, padding: '10px 14px', borderRadius: 10, border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover, color: cores.textMain, fontSize: 14 }}
        />
        <Botao onClick={enviar} disabled={aguardando || !texto.trim()} aria-label="Enviar pergunta">
          {Icones.enviar}
        </Botao>
      </div>
    </div>
  );
}
