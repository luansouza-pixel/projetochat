import React, { useState } from 'react';
import { api, formatarTelefone } from '../../lib/cliente';
import { Icones } from '../Icones';
import { useSessao } from '../Sessao';
import { Botao, estiloCampo, useUi } from '../ui';
import type { ConversaDetalhe } from './tipos';

export function ResumoCliente({ conversa, aoFechar, aoAbrirHistorico, aoSalvar }: {
  conversa: ConversaDetalhe;
  aoFechar: () => void;
  aoAbrirHistorico: () => void;
  aoSalvar: () => void;
}) {
  const { cores, isMobile, avisar } = useUi();
  const { pode } = useSessao();
  const { contato } = conversa;
  const [notas, setNotas] = useState(contato.notas || '');
  const [salvando, setSalvando] = useState(false);
  const alterado = notas !== (contato.notas || '');

  const salvarNotas = async () => {
    setSalvando(true);
    try {
      await api(`/api/contatos/${contato.id}`, { metodo: 'PUT', corpo: { notas } });
      avisar('Anotações salvas.', 'ok');
      aoSalvar();
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setSalvando(false);
    }
  };

  const linha = (rotulo: string, valor: React.ReactNode) => (
    <div>
      <div style={{ fontSize: 11, color: cores.textMuted, marginBottom: 2 }}>{rotulo}</div>
      <div style={{ color: cores.textMain, fontWeight: 500, wordBreak: 'break-word' }}>{valor || '-'}</div>
    </div>
  );

  return (
    <aside
      style={
        isMobile
          ? { position: 'fixed', top: 56, right: 0, bottom: 0, width: '85%', maxWidth: 300, backgroundColor: cores.bgPanel, borderLeft: `1px solid ${cores.border}`, zIndex: 80, padding: 20, overflowY: 'auto', boxShadow: '-4px 0 20px rgba(0,0,0,0.15)' }
          : { width: 280, borderLeft: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, padding: 20, overflowY: 'auto', flexShrink: 0 }
      }
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: cores.textMuted, letterSpacing: 0.6 }}>RESUMO DO CLIENTE</span>
        <button type="button" aria-label="Fechar resumo" onClick={aoFechar} style={{ background: 'none', border: 'none', color: cores.textMuted, cursor: 'pointer', display: 'flex' }}>
          {Icones.fechar}
        </button>
      </div>

      <div style={{ textAlign: 'center', paddingBottom: 20, borderBottom: `1px solid ${cores.border}`, marginBottom: 20 }}>
        <div style={{ width: 64, height: 64, borderRadius: '50%', backgroundColor: cores.accent + '18', color: cores.accentTexto, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, fontWeight: 700, margin: '0 auto 12px' }}>
          {contato.nome.charAt(0)}
        </div>
        <h3 style={{ margin: '0 0 4px 0', fontSize: 16, color: cores.textMain }}>{contato.nome}</h3>
        <span style={{ fontSize: 12, color: cores.textMuted }}>{contato.empresaContato || 'Cliente'}</span>
        {contato.tags.length > 0 && (
          <div style={{ marginTop: 10, display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
            {contato.tags.map((t) => (
              <span key={t} style={{ padding: '4px 10px', borderRadius: 99, backgroundColor: cores.accent + '15', color: cores.accentTexto, fontSize: 11, fontWeight: 700 }}>{t}</span>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13, marginBottom: 20 }}>
        {linha('WhatsApp', formatarTelefone(contato.telefone))}
        {linha('E-mail', contato.email)}
        {linha('Canal / Filial', [conversa.canal?.nome, conversa.filial?.nome].filter(Boolean).join(' • '))}
        {linha('Protocolo', conversa.protocolo)}
        <div>
          <div style={{ fontSize: 11, color: cores.textMuted, marginBottom: 4 }}>Anotações internas</div>
          {pode('contatos.gerenciar') ? (
            <>
              <textarea
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                rows={4}
                placeholder="Nenhuma observação registrada."
                style={{ ...estiloCampo(cores), fontSize: 12, lineHeight: 1.45, resize: 'vertical', fontFamily: 'inherit' }}
              />
              {alterado && (
                <Botao onClick={salvarNotas} disabled={salvando} style={{ marginTop: 6, width: '100%' }}>
                  {salvando ? 'Salvando...' : 'Salvar anotações'}
                </Botao>
              )}
            </>
          ) : (
            <div style={{ padding: 10, borderRadius: 8, backgroundColor: cores.bgSubtle, color: cores.textMain, fontSize: 12, lineHeight: 1.45 }}>
              {contato.notas || 'Nenhuma observação registrada.'}
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={aoAbrirHistorico}
        style={{ width: '100%', padding: 10, borderRadius: 8, border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover, color: cores.accentTexto, fontWeight: 600, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
      >
        {Icones.historico} Ver histórico completo
      </button>
    </aside>
  );
}
