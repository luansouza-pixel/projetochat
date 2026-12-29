import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { acaoDoEnvio, ACEITOS, enviarArquivo, formatarTamanho, LIMITE_UPLOAD_CLIENTE, MSG_ARQUIVO_GRANDE, type ArquivoResumo } from '../../lib/arquivosCliente';
import { filtrarRespostas, type RespostaRapida } from '../../lib/respostasRapidas';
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
      style={{ background: 'none', border: 'none', borderRadius: 8, cursor: ativo ? 'pointer' : 'not-allowed', color: cores.textMuted, padding: 10, display: 'flex', opacity: ativo ? 1 : 0.4 }}
    >
      {children}
    </button>
  );
}

/** O que os botões rápidos do chat podem fazer no campo */
export type ControleCompositor = { inserir: (texto: string, foto?: File | null) => void; abrirRespostas: () => void };

const SEM_RESPOSTAS: RespostaRapida[] = [];
const ALTURA_MAXIMA = 150;

type Pendente = { arquivo: File; previa: string | null };

export function Compositor({
  cor,
  placeholder,
  desativado = false,
  somenteTexto = false,
  estiloCampo,
  antes,
  barra,
  respostas = SEM_RESPOSTAS,
  controle,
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
  /** Linha de botões rápidos acima do campo (produto, orçamento, respostas) */
  barra?: React.ReactNode;
  /** Respostas rápidas: "/" no campo abre a lista */
  respostas?: RespostaRapida[];
  controle?: React.Ref<ControleCompositor>;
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
  const campo = useRef<HTMLTextAreaElement>(null);
  // Lista de respostas: aberta pelo botão, ou por "/" no campo (Esc fecha até o texto mudar)
  const [listaPeloBotao, setListaPeloBotao] = useState(false);
  const [fechadaEm, setFechadaEm] = useState<string | null>(null);
  const [marcada, setMarcada] = useState(0);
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

  // O campo cresce com o texto, até um limite
  useLayoutEffect(() => {
    const el = campo.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, ALTURA_MAXIMA)}px`;
  }, [texto, gravando]);

  const acrescentar = (novo: string) => {
    // Um "/atalho" digitado é trocado; qualquer outro texto fica, com o novo embaixo
    setTexto((atual) => (atual.trim() && filtrarRespostas(atual, SEM_RESPOSTAS) === null ? `${atual.trimEnd()}\n\n${novo}` : novo));
    setListaPeloBotao(false);
    campo.current?.focus();
  };
  useImperativeHandle(controle, () => ({
    // A foto do produto entra como anexo, com o texto de legenda; um anexo já escolhido não é trocado
    inserir: (novo, foto) => {
      acrescentar(novo);
      if (foto && !pendente) escolher(foto);
    },
    abrirRespostas: () => {
      setMarcada(0);
      setListaPeloBotao((aberta) => !aberta);
      campo.current?.focus();
    },
  }));

  const usaRespostas = !desativado && !somenteTexto;
  const filtradas = usaRespostas && respostas.length && fechadaEm !== texto ? filtrarRespostas(texto, respostas) : null;
  const opcoes = filtradas ?? (usaRespostas && listaPeloBotao ? respostas : null);
  const escolhida = opcoes?.length ? opcoes[Math.min(marcada, opcoes.length - 1)] : null;

  const teclas = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (opcoes && e.key === 'Escape') {
      e.preventDefault();
      setListaPeloBotao(false);
      setFechadaEm(texto);
      return;
    }
    if (opcoes?.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setMarcada((m) => (Math.min(m, opcoes.length - 1) + (e.key === 'ArrowDown' ? 1 : -1) + opcoes.length) % opcoes.length);
      return;
    }
    if (escolhida && (e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
      e.preventDefault();
      acrescentar(escolhida.texto);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      // "/atalho" que não existe não vai para o cliente por engano (Esc fecha a lista e libera o envio)
      if (filtradas) return;
      enviar();
    }
  };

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
    <div ref={raiz} style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 8, outline: arrastando ? `2px dashed ${cor}` : 'none', outlineOffset: 4, borderRadius: 12 }}>
      {opcoes && !gravando && (
        <div role="listbox" aria-label="Respostas rápidas" style={{ position: 'absolute', left: 0, right: 0, bottom: '100%', marginBottom: 8, maxHeight: 280, overflowY: 'auto', backgroundColor: cores.bgPanel, border: `1px solid ${cores.border}`, borderRadius: 10, boxShadow: 'var(--sombra-flutuante)', zIndex: 5 }}>
          {opcoes.length === 0 && <p style={{ margin: 0, padding: 14, fontSize: 13, color: cores.textMuted }}>{respostas.length ? 'Nenhuma resposta com esse atalho.' : 'Nenhuma resposta cadastrada. O gestor cadastra em Configurações → Respostas rápidas.'}</p>}
          {opcoes.map((r) => (
            <div
              key={r.id}
              role="option"
              aria-selected={r === escolhida}
              ref={r === escolhida ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              className="fc-linha"
              onMouseDown={(e) => {
                e.preventDefault();
                acrescentar(r.texto);
              }}
              style={{ padding: '9px 14px', cursor: 'pointer', borderBottom: `1px solid ${cores.border}` }}
            >
              <div style={{ fontWeight: 600, fontSize: 13, color: cores.accentTexto }}>/{r.atalho}</div>
              <div className="fc-elipse" style={{ fontSize: 12, color: cores.textMuted }}>{r.texto}</div>
            </div>
          ))}
        </div>
      )}
      {barra && !gravando && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{barra}</div>}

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

      <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end' }}>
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
            <textarea
              ref={campo}
              rows={1}
              aria-label="Mensagem"
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value);
                setMarcada(0);
                setFechadaEm(null);
                setListaPeloBotao(false);
              }}
              onBlur={() => setListaPeloBotao(false)}
              onKeyDown={teclas}
              onPaste={(e) => {
                const arquivo = Array.from(e.clipboardData.files)[0];
                if (arquivo && anexosLiberados) {
                  e.preventDefault();
                  escolher(arquivo);
                }
              }}
              disabled={desativado || pendenteAudio}
              placeholder={pendente ? (pendenteAudio ? 'Áudio não leva legenda' : 'Legenda (opcional)...') : placeholder}
              style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', maxHeight: ALTURA_MAXIMA, marginLeft: 4, padding: '9px 12px', borderRadius: 10, border: `1px solid ${cores.border}`, fontSize: 14, lineHeight: 1.45, resize: 'none', backgroundColor: cores.bgHover, color: cores.textMain, ...estiloCampo }}
            />
            <button
              type="button"
              aria-label="Enviar"
              onClick={enviar}
              disabled={enviando || desativado}
              className="fc-botao"
              style={{ width: 40, height: 40, flexShrink: 0, marginLeft: 4, backgroundColor: cor, color: '#FFF', border: 'none', borderRadius: 10, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: enviando || desativado ? 0.6 : 1 }}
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
