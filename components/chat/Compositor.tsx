import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { acaoDoEnvio, ACEITOS, enviarArquivo, formatarTamanho, LIMITE_UPLOAD_CLIENTE, MSG_ARQUIVO_GRANDE, type ArquivoResumo } from '../../lib/arquivosCliente';
import type { Localizacao } from '../../lib/whatsapp/tipos';
import { Icones } from '../Icones';
import { useUi } from '../ui';
import { GravadorAudio, MSG_EXIGE_HTTPS, podeGravar } from './GravadorAudio';
import { ModalLocalizacao } from './ModalLocalizacao';

// Campo de envio dos chats: texto, anexo (clipe, colar ou arrastar), áudio gravado e localização.
// Cada aoEnviar* devolve true quando a mensagem foi aceita (o campo é limpo).

const semAssinatura = () => () => undefined;

function BotaoIcone({ rotulo, dica, ativo, onClick, children }: { rotulo: string; dica?: string; ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  const { cores } = useUi();
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={dica ?? rotulo}
      onClick={onClick}
      disabled={!ativo}
      style={{ background: 'none', border: 'none', borderRadius: 8, cursor: ativo ? 'pointer' : 'not-allowed', color: cores.textMuted, padding: 6, display: 'flex', opacity: ativo ? 1 : 0.4 }}
    >
      {children}
    </button>
  );
}

type Pendente = { arquivo: File; previa: string | null };

export function Compositor({
  cor,
  placeholder,
  desativado = false,
  somenteTexto = false,
  estiloCampo,
  antes,
  areaRef,
  aoEnviarTexto,
  aoEnviarArquivo,
  aoEnviarLocalizacao,
}: {
  /** Cor do botão de enviar e dos destaques */
  cor: string;
  placeholder: string;
  desativado?: boolean;
  /** Esconde anexo, áudio e localização (ex.: nota interna) */
  somenteTexto?: boolean;
  estiloCampo?: React.CSSProperties;
  /** Botões extras à esquerda (ex.: nota interna) */
  antes?: React.ReactNode;
  /** Área de mensagens onde também se pode soltar arquivos */
  areaRef?: React.RefObject<HTMLElement | null>;
  aoEnviarTexto: (texto: string) => Promise<boolean>;
  aoEnviarArquivo: (arquivo: ArquivoResumo, legenda?: string) => Promise<boolean>;
  aoEnviarLocalizacao: (l: Localizacao) => Promise<boolean>;
}) {
  const { cores, avisar } = useUi();
  const [texto, setTexto] = useState('');
  const [pendente, setPendente] = useState<Pendente | null>(null);
  const [gravando, setGravando] = useState(false);
  const [modalLocal, setModalLocal] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const seletor = useRef<HTMLInputElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  // Só o navegador sabe se a página é segura; no servidor o botão nasce liberado
  const gravacaoPossivel = useSyncExternalStore(semAssinatura, podeGravar, () => true);
  const anexosLiberados = !desativado && !somenteTexto;

  // Libera a prévia da imagem quando ela sai da tela
  useEffect(() => () => {
    if (pendente?.previa) URL.revokeObjectURL(pendente.previa);
  }, [pendente]);

  const escolher = (arquivo: File | undefined | null) => {
    if (!arquivo || !anexosLiberados) return;
    if (arquivo.size > LIMITE_UPLOAD_CLIENTE) return avisar(MSG_ARQUIVO_GRANDE);
    setPendente({ arquivo, previa: arquivo.type.startsWith('image/') ? URL.createObjectURL(arquivo) : null });
  };
  const escolherRef = useRef(escolher);
  useEffect(() => {
    escolherRef.current = escolher;
  });

  // Arrastar e soltar sobre o compositor ou a área de mensagens
  useEffect(() => {
    const alvos = [raiz.current, areaRef?.current].filter((a): a is HTMLElement => !!a);
    const sobre = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      setArrastando(true);
    };
    const saiu = (e: DragEvent) => {
      if (e.currentTarget === e.target) setArrastando(false);
    };
    const soltou = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      setArrastando(false);
      escolherRef.current(e.dataTransfer.files[0]);
    };
    for (const a of alvos) {
      a.addEventListener('dragover', sobre);
      a.addEventListener('dragleave', saiu);
      a.addEventListener('drop', soltou);
    }
    return () => {
      for (const a of alvos) {
        a.removeEventListener('dragover', sobre);
        a.removeEventListener('dragleave', saiu);
        a.removeEventListener('drop', soltou);
      }
    };
  }, [areaRef]);

  const executar = async (acao: () => Promise<boolean>) => {
    if (enviando) return;
    setEnviando(true);
    try {
      if (await acao()) {
        setTexto('');
        setPendente(null);
      }
    } catch (erro) {
      avisar((erro as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  // Ao entrar em nota interna o anexo pendente é descartado (a nota nunca vai ao cliente como legenda)
  const [somenteTextoAntes, setSomenteTextoAntes] = useState(somenteTexto);
  if (somenteTexto !== somenteTextoAntes) {
    setSomenteTextoAntes(somenteTexto);
    if (somenteTexto && pendente) setPendente(null);
  }

  const enviar = () => {
    const acao = acaoDoEnvio({ pendente: pendente && { name: pendente.arquivo.name, type: pendente.arquivo.type }, somenteTexto, texto });
    if (acao.tipo === 'arquivo' && pendente) {
      const { arquivo } = pendente;
      return executar(async () => aoEnviarArquivo(await enviarArquivo(arquivo, arquivo.name || 'imagem.png'), acao.legenda));
    }
    if (acao.tipo === 'texto') executar(() => aoEnviarTexto(acao.texto));
  };
  const pendenteAudio = !!pendente?.arquivo.type.startsWith('audio/');

  return (
    <div ref={raiz} style={{ display: 'flex', flexDirection: 'column', gap: 8, outline: arrastando ? `2px dashed ${cor}` : 'none', outlineOffset: 4, borderRadius: 12 }}>
      {pendente && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 10, borderRadius: 10, border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover }}>
          {pendente.previa ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pendente.previa} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 6 }} />
          ) : (
            <span style={{ color: cores.textMuted }}>{Icones.documento}</span>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ color: cores.textMain, fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pendente.arquivo.name || 'Imagem colada'}</div>
            <div style={{ color: cores.textMuted, fontSize: 12 }}>
              {formatarTamanho(pendente.arquivo.size)} • {pendenteAudio ? 'áudio não leva legenda' : 'o texto digitado vai como legenda'}
            </div>
          </div>
          <button type="button" onClick={() => setPendente(null)} disabled={enviando} style={{ background: 'none', border: `1px solid ${cores.border}`, borderRadius: 8, padding: '6px 10px', color: cores.textMain, cursor: 'pointer', fontSize: 13 }}>
            Cancelar
          </button>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        {antes}
        {!somenteTexto && !gravando && (
          <>
            <BotaoIcone rotulo="Anexar arquivo" onClick={() => seletor.current?.click()} ativo={anexosLiberados && !pendente}>{Icones.anexo}</BotaoIcone>
            <BotaoIcone rotulo="Gravar áudio" dica={gravacaoPossivel ? undefined : MSG_EXIGE_HTTPS} onClick={() => setGravando(true)} ativo={anexosLiberados && !pendente && gravacaoPossivel}>
              {Icones.microfone}
            </BotaoIcone>
            <BotaoIcone rotulo="Enviar localização" onClick={() => setModalLocal(true)} ativo={anexosLiberados && !pendente}>{Icones.localizacao}</BotaoIcone>
            <input
              ref={seletor}
              type="file"
              accept={ACEITOS}
              hidden
              onChange={(e) => {
                escolher(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </>
        )}

        {gravando ? (
          <GravadorAudio
            cor={cor}
            aoCancelar={() => setGravando(false)}
            aoConcluir={async (arquivo) => {
              await executar(() => aoEnviarArquivo(arquivo));
              setGravando(false);
            }}
          />
        ) : (
          <>
            <input
              type="text"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && enviar()}
              onPaste={(e) => {
                const arquivo = Array.from(e.clipboardData.files)[0];
                if (arquivo && anexosLiberados) {
                  e.preventDefault();
                  escolher(arquivo);
                }
              }}
              disabled={desativado || pendenteAudio}
              placeholder={pendente ? (pendenteAudio ? 'Áudio não leva legenda' : 'Legenda (opcional)...') : placeholder}
              style={{ flex: 1, minWidth: 0, padding: '12px 16px', borderRadius: 24, border: `1px solid ${cores.border}`, fontSize: 14, outline: 'none', backgroundColor: cores.bgHover, color: cores.textMain, ...estiloCampo }}
            />
            <button
              type="button"
              aria-label="Enviar"
              onClick={enviar}
              disabled={enviando || desativado}
              style={{ width: 42, height: 42, flexShrink: 0, backgroundColor: cor, color: '#FFF', border: 'none', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: enviando || desativado ? 0.6 : 1 }}
            >
              {Icones.enviar}
            </button>
          </>
        )}
      </div>

      {modalLocal && (
        <ModalLocalizacao
          aoFechar={() => setModalLocal(false)}
          aoEnviar={async (l) => {
            await executar(async () => {
              const ok = await aoEnviarLocalizacao(l);
              if (ok) setModalLocal(false);
              return ok;
            });
          }}
        />
      )}
    </div>
  );
}
