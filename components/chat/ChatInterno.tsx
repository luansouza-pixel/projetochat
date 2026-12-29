import React, { useEffect, useRef } from 'react';
import { api, formatarHora, useDados } from '../../lib/cliente';
import { Icones } from '../Icones';
import { useSessao } from '../Sessao';
import { useUi } from '../ui';
import type { Localizacao } from '../../lib/whatsapp/tipos';
import { Compositor } from './Compositor';
import { ConteudoMensagem } from './ConteudoMensagem';
import type { ArquivoResumo, UsuarioResumo } from './tipos';

type MensagemInterna = {
  id: number;
  tipo: string;
  texto: string;
  remetenteId: number;
  criadoEm: string;
  remetente: { nome: string };
  arquivo: ArquivoResumo | null;
  localizacao: Localizacao | null;
};

export function ChatInterno({ colega, aoVoltar, aoLer }: { colega: UsuarioResumo | null; aoVoltar: () => void; aoLer: () => void }) {
  const { cores, isMobile } = useUi();
  const { sessao } = useSessao();
  const mensagens = useDados<MensagemInterna[]>(colega ? `/api/interno?com=${colega.id}` : null, 4000);
  const fimRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const total = mensagens.dados?.length || 0;

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (total) aoLer();
  }, [total, aoLer]);

  if (!colega) return null;

  /** Erros sobem para o compositor, que mostra o aviso */
  const enviar = async (corpo: Record<string, unknown>) => {
    const nova = await api<MensagemInterna>('/api/interno', { corpo: { destinatarioId: colega.id, ...corpo } });
    mensagens.setDados((atual) => [...(atual || []), nova]);
    return true;
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: cores.bgScreen, minWidth: 0 }}>
      <div style={{ height: 60, padding: isMobile ? '0 12px' : '0 20px', borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        {isMobile && (
          <button type="button" aria-label="Voltar" onClick={aoVoltar} style={{ background: 'none', border: 'none', color: cores.accentTexto, cursor: 'pointer', display: 'flex', padding: 4 }}>
            {Icones.voltar}
          </button>
        )}
        <div style={{ width: 9, height: 9, borderRadius: '50%', backgroundColor: cores.interno }} />
        <span style={{ fontWeight: 600, color: cores.textMain, fontSize: 15 }}>{colega.nome}</span>
        <span style={{ padding: '2px 8px', backgroundColor: cores.interno + '1F', color: cores.interno, borderRadius: 6, fontSize: 11, fontWeight: 700 }}>INTERNO</span>
      </div>

      <div ref={areaRef} style={{ flex: 1, overflowY: 'auto', padding: isMobile ? 16 : 24 }}>
        {total === 0 && !mensagens.carregando && <p style={{ textAlign: 'center', color: cores.textMuted, fontSize: 13 }}>Nenhuma mensagem ainda.</p>}
        {(mensagens.dados || []).map((m) => {
          const minha = m.remetenteId === sessao.usuario.id;
          return (
            <div key={m.id} style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', alignItems: minha ? 'flex-end' : 'flex-start' }}>
              <span style={{ fontSize: 11, color: cores.textMuted, marginBottom: 4, padding: '0 4px', fontWeight: 600 }}>
                {m.remetente.nome} • {formatarHora(m.criadoEm)}
              </span>
              <div style={{ padding: '11px 15px', borderRadius: 14, backgroundColor: minha ? cores.internoFundo : cores.bgChatContato, color: minha ? '#FFF' : cores.textMain, maxWidth: isMobile ? '86%' : '68%', lineHeight: 1.5, fontSize: 14, wordBreak: 'break-word', border: minha ? 'none' : `1px solid ${cores.border}` }}>
                <ConteudoMensagem mensagem={m} corTexto={minha ? '#FFF' : cores.textMain} />
              </div>
            </div>
          );
        })}
        <div ref={fimRef} />
      </div>

      <div style={{ padding: isMobile ? '10px 12px' : '14px 20px', backgroundColor: cores.bgPanel, borderTop: `1px solid ${cores.border}` }}>
        <Compositor
          cor={cores.internoFundo}
          areaRef={areaRef}
          placeholder="Mensagem interna..."
          aoEnviarTexto={(texto) => enviar({ texto })}
          aoEnviarArquivo={(arquivo, legenda) => enviar({ arquivoId: arquivo.id, ...(legenda ? { texto: legenda } : {}) })}
          aoEnviarLocalizacao={(localizacao) => enviar({ localizacao })}
        />
      </div>
    </div>
  );
}
