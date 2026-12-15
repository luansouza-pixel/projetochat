import React, { useEffect, useState } from 'react';
import { formatarTamanho, urlArquivo, type ArquivoResumo } from '../../lib/arquivosCliente';
import { linkMapa } from '../../lib/localizacao';
import type { Localizacao } from '../../lib/whatsapp/tipos';
import { Icones } from '../Icones';
import { useUi } from '../ui';

// Corpo de uma mensagem do chat (cliente ou interno): texto, imagem, vídeo, áudio, documento ou localização.

const MARCADORES = new Set(['[imagem]', '[áudio]', '[vídeo]', '[documento]', '[figurinha]']);
const TIPOS_MIDIA = new Set(['imagem', 'video', 'audio', 'documento', 'figurinha']);

export type MensagemConteudo = { tipo: string; texto: string | null; arquivo: ArquivoResumo | null; localizacao: Localizacao | null };

function ImagemAmpliada({ src, nome, aoFechar }: { src: string; nome: string; aoFechar: () => void }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [aoFechar]);
  return (
    <div
      role="dialog"
      aria-label={nome}
      onClick={aoFechar}
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.85)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'zoom-out' }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={nome} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 6 }} />
    </div>
  );
}

export function ConteudoMensagem({ mensagem, corTexto }: { mensagem: MensagemConteudo; corTexto: string }) {
  const { cores } = useUi();
  const [ampliada, setAmpliada] = useState(false);
  const { tipo, texto, arquivo, localizacao } = mensagem;
  const legenda = texto && !MARCADORES.has(texto) ? texto : null;
  const textoLegenda = legenda && <div style={{ marginTop: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{legenda}</div>;

  if (tipo === 'localizacao' && localizacao) {
    return (
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <span style={{ color: corTexto, flexShrink: 0, marginTop: 2 }}>{Icones.localizacao}</span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{localizacao.nome || 'Localização'}</div>
          {localizacao.endereco && <div style={{ fontSize: 13, opacity: 0.9 }}>{localizacao.endereco}</div>}
          <div style={{ fontSize: 12, opacity: 0.75 }}>
            {localizacao.latitude}, {localizacao.longitude}
          </div>
          <a href={linkMapa(localizacao)} target="_blank" rel="noopener noreferrer" style={{ color: corTexto, fontSize: 13, fontWeight: 600, textDecoration: 'underline' }}>
            Abrir no mapa
          </a>
        </div>
      </div>
    );
  }

  if (TIPOS_MIDIA.has(tipo) && !arquivo) {
    return (
      <div>
        <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{texto}</div>
        <div style={{ fontSize: 12, fontStyle: 'italic', opacity: 0.75 }}>mídia indisponível</div>
      </div>
    );
  }

  if (arquivo) {
    const src = urlArquivo(arquivo.id);
    if (arquivo.mime.startsWith('image/')) {
      return (
        <div>
          <button type="button" onClick={() => setAmpliada(true)} title="Ampliar" style={{ padding: 0, border: 'none', background: 'none', cursor: 'zoom-in', display: 'block' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={arquivo.nome} style={{ maxWidth: 260, maxHeight: 260, width: '100%', objectFit: 'cover', borderRadius: 8, display: 'block' }} />
          </button>
          {textoLegenda}
          {ampliada && <ImagemAmpliada src={src} nome={arquivo.nome} aoFechar={() => setAmpliada(false)} />}
        </div>
      );
    }
    if (arquivo.mime.startsWith('video/')) {
      return (
        <div>
          <video controls preload="metadata" src={src} style={{ maxWidth: 300, width: '100%', borderRadius: 8, display: 'block' }} />
          {textoLegenda}
        </div>
      );
    }
    if (arquivo.mime.startsWith('audio/')) {
      return (
        <div>
          <audio controls preload="metadata" src={src} style={{ width: 260, maxWidth: '100%', display: 'block' }} />
          {textoLegenda}
        </div>
      );
    }
    return (
      <div>
        <a
          href={src}
          download={arquivo.nome}
          style={{ display: 'flex', alignItems: 'center', gap: 10, color: corTexto, textDecoration: 'none', padding: '6px 4px', borderRadius: 8, border: `1px solid ${cores.border}55` }}
        >
          <span style={{ flexShrink: 0 }}>{Icones.documento}</span>
          <span style={{ minWidth: 0, flex: 1 }}>
            <span style={{ display: 'block', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{arquivo.nome}</span>
            <span style={{ display: 'block', fontSize: 12, opacity: 0.75 }}>{formatarTamanho(arquivo.tamanho)}</span>
          </span>
          <span style={{ flexShrink: 0 }} title="Baixar">{Icones.baixar}</span>
        </a>
        {textoLegenda}
      </div>
    );
  }

  return <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{texto}</div>;
}
