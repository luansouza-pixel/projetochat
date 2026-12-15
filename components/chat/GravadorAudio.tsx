import React, { useEffect, useRef, useState } from 'react';
import { enviarArquivo, type ArquivoResumo } from '../../lib/arquivosCliente';
import { Icones } from '../Icones';
import { useUi } from '../ui';

// Grava áudio pelo navegador, mostra prévia e envia como mensagem de voz (o servidor converte para ogg/opus).

const MAXIMO_SEGUNDOS = 5 * 60;
export const MSG_EXIGE_HTTPS = 'Gravar áudio exige HTTPS';

/** O navegador só libera o microfone em HTTPS (ou localhost) e com MediaRecorder */
export function podeGravar(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

function formatoGravacao(): string {
  for (const tipo of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm']) {
    if (MediaRecorder.isTypeSupported(tipo)) return tipo;
  }
  return '';
}

const relogio = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Botão do gravador; com `cor` é o botão de destaque */
function BotaoGravador({ rotulo, onClick, cor, children }: { rotulo: string; onClick: () => void; cor?: string; children: React.ReactNode }) {
  const { cores } = useUi();
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={rotulo}
      onClick={onClick}
      style={{ height: 38, padding: '0 14px', borderRadius: 19, border: cor ? 'none' : `1px solid ${cores.border}`, backgroundColor: cor ?? cores.bgHover, color: cor ? '#FFF' : cores.textMain, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}
    >
      {children}
    </button>
  );
}

type Estado = { fase: 'gravando'; segundos: number } | { fase: 'previa'; audio: Blob; url: string } | { fase: 'enviando' };

/** Montado quando o operador clica no microfone; já começa a gravar. */
export function GravadorAudio({ cor, aoConcluir, aoCancelar }: { cor: string; aoConcluir: (arquivo: ArquivoResumo) => Promise<void>; aoCancelar: () => void }) {
  const { cores, avisar } = useUi();
  const [estado, setEstado] = useState<Estado>({ fase: 'gravando', segundos: 0 });
  const gravador = useRef<MediaRecorder | null>(null);
  const fluxo = useRef<MediaStream | null>(null);
  const descartar = useRef(false);
  const urlPrevia = useRef<string | null>(null);

  useEffect(() => {
    let ativo = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    (async () => {
      try {
        const midia = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!ativo) return midia.getTracks().forEach((t) => t.stop());
        fluxo.current = midia;
        const tipo = formatoGravacao();
        const rec = new MediaRecorder(midia, tipo ? { mimeType: tipo } : undefined);
        const partes: Blob[] = [];
        rec.ondataavailable = (e) => e.data.size && partes.push(e.data);
        rec.onstop = () => {
          midia.getTracks().forEach((t) => t.stop());
          clearInterval(timer);
          if (descartar.current || !ativo) return;
          const audio = new Blob(partes, { type: rec.mimeType || 'audio/webm' });
          const url = URL.createObjectURL(audio);
          urlPrevia.current = url;
          setEstado({ fase: 'previa', audio, url });
        };
        rec.start();
        gravador.current = rec;
        const inicio = Date.now();
        timer = setInterval(() => {
          const segundos = Math.floor((Date.now() - inicio) / 1000);
          if (segundos >= MAXIMO_SEGUNDOS && rec.state === 'recording') rec.stop();
          else setEstado((e) => (e.fase === 'gravando' ? { fase: 'gravando', segundos } : e));
        }, 250);
      } catch (erro) {
        const negado = (erro as DOMException)?.name === 'NotAllowedError';
        avisar(negado ? 'Permita o uso do microfone no navegador.' : 'Não foi possível usar o microfone.');
        aoCancelar();
      }
    })();
    return () => {
      ativo = false;
      clearInterval(timer);
      descartar.current = true;
      if (gravador.current?.state === 'recording') gravador.current.stop();
      fluxo.current?.getTracks().forEach((t) => t.stop());
      if (urlPrevia.current) URL.revokeObjectURL(urlPrevia.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parar = () => gravador.current?.state === 'recording' && gravador.current.stop();
  const cancelar = () => {
    descartar.current = true;
    if (gravador.current?.state === 'recording') gravador.current.stop();
    aoCancelar();
  };
  const enviar = async () => {
    if (estado.fase !== 'previa') return;
    const { audio } = estado;
    setEstado({ fase: 'enviando' });
    try {
      const nome = audio.type.includes('ogg') ? 'voz.ogg' : 'voz.webm';
      await aoConcluir(await enviarArquivo(audio, nome, true));
    } catch (erro) {
      avisar((erro as Error).message);
      aoCancelar();
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10, minHeight: 42 }}>
      {estado.fase === 'gravando' && (
        <>
          <span aria-hidden style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: cores.danger }} />
          <span style={{ color: cores.textMain, fontVariantNumeric: 'tabular-nums', fontSize: 14 }}>
            Gravando {relogio(estado.segundos)} / {relogio(MAXIMO_SEGUNDOS)}
          </span>
          <span style={{ flex: 1 }} />
          <BotaoGravador rotulo="Cancelar gravação" onClick={cancelar}>{Icones.lixeira} Cancelar</BotaoGravador>
          <BotaoGravador rotulo="Parar gravação" onClick={parar} cor={cor}>{Icones.parar} Parar</BotaoGravador>
        </>
      )}
      {estado.fase === 'previa' && (
        <>
          <audio controls src={estado.url} style={{ flex: 1, minWidth: 0, height: 38 }} />
          <BotaoGravador rotulo="Descartar áudio" onClick={cancelar}>{Icones.lixeira} Descartar</BotaoGravador>
          <BotaoGravador rotulo="Enviar áudio" onClick={enviar} cor={cor}>{Icones.enviar} Enviar</BotaoGravador>
        </>
      )}
      {estado.fase === 'enviando' && <span style={{ color: cores.textMuted, fontSize: 14 }}>Enviando áudio...</span>}
    </div>
  );
}
