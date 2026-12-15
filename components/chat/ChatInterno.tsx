import React, { useEffect, useRef, useState } from 'react';
import { api, formatarHora, useDados } from '../../lib/cliente';
import { Icones } from '../Icones';
import { useSessao } from '../Sessao';
import { useUi } from '../ui';
import type { UsuarioResumo } from './tipos';

type MensagemInterna = { id: number; texto: string; remetenteId: number; criadoEm: string; remetente: { nome: string } };

export function ChatInterno({ colega, aoVoltar, aoLer }: { colega: UsuarioResumo | null; aoVoltar: () => void; aoLer: () => void }) {
  const { cores, isMobile, avisar } = useUi();
  const { sessao } = useSessao();
  const mensagens = useDados<MensagemInterna[]>(colega ? `/api/interno?com=${colega.id}` : null, 4000);
  const [texto, setTexto] = useState('');
  const fimRef = useRef<HTMLDivElement>(null);
  const total = mensagens.dados?.length || 0;

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (total) aoLer();
  }, [total, aoLer]);

  if (!colega) return null;

  const enviar = async () => {
    const conteudo = texto.trim();
    if (!conteudo) return;
    try {
      const nova = await api<MensagemInterna>('/api/interno', { corpo: { destinatarioId: colega.id, texto: conteudo } });
      mensagens.setDados((atual) => [...(atual || []), nova]);
      setTexto('');
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: cores.bgScreen, minWidth: 0 }}>
      <div style={{ height: 60, padding: isMobile ? '0 12px' : '0 20px', borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        {isMobile && (
          <button type="button" aria-label="Voltar" onClick={aoVoltar} style={{ background: 'none', border: 'none', color: cores.accent, cursor: 'pointer', display: 'flex', padding: 4 }}>
            {Icones.voltar}
          </button>
        )}
        <div style={{ width: 9, height: 9, borderRadius: '50%', backgroundColor: cores.interno }} />
        <span style={{ fontWeight: 600, color: cores.textMain, fontSize: 15 }}>{colega.nome}</span>
        <span style={{ padding: '2px 8px', backgroundColor: cores.interno + '1F', color: cores.interno, borderRadius: 6, fontSize: 11, fontWeight: 700 }}>INTERNO</span>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: isMobile ? 16 : 24 }}>
        {total === 0 && !mensagens.carregando && <p style={{ textAlign: 'center', color: cores.textMuted, fontSize: 13 }}>Nenhuma mensagem ainda.</p>}
        {(mensagens.dados || []).map((m) => {
          const minha = m.remetenteId === sessao.usuario.id;
          return (
            <div key={m.id} style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', alignItems: minha ? 'flex-end' : 'flex-start' }}>
              <span style={{ fontSize: 11, color: cores.textMuted, marginBottom: 4, padding: '0 4px', fontWeight: 600 }}>
                {m.remetente.nome} • {formatarHora(m.criadoEm)}
              </span>
              <div style={{ padding: '11px 15px', borderRadius: 14, backgroundColor: minha ? cores.interno : cores.bgChatContato, color: minha ? '#FFF' : cores.textMain, maxWidth: isMobile ? '86%' : '68%', lineHeight: 1.5, fontSize: 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word', border: minha ? 'none' : `1px solid ${cores.border}` }}>
                {m.texto}
              </div>
            </div>
          );
        })}
        <div ref={fimRef} />
      </div>

      <div style={{ padding: isMobile ? '10px 12px' : '14px 20px', backgroundColor: cores.bgPanel, borderTop: `1px solid ${cores.border}`, display: 'flex', gap: 10 }}>
        <input
          type="text"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && enviar()}
          placeholder="Mensagem interna..."
          style={{ flex: 1, padding: '12px 16px', borderRadius: 24, border: `1px solid ${cores.border}`, fontSize: 14, outline: 'none', backgroundColor: cores.bgHover, color: cores.textMain }}
        />
        <button type="button" aria-label="Enviar" onClick={enviar} style={{ width: 42, height: 42, flexShrink: 0, backgroundColor: cores.interno, color: '#FFF', border: 'none', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {Icones.enviar}
        </button>
      </div>
    </div>
  );
}
