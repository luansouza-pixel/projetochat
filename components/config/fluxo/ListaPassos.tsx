import React, { useState } from 'react';
import { DESCRICOES_TIPO, moverPasso, NOMES_TIPO, novoPasso, referenciasPara, removerPasso } from '../../../lib/fluxo/edicao';
import { TIPOS_PASSO, type Definicao, type Passo, type TipoPasso } from '../../../lib/fluxo/tipos';
import { Botao, Modal, useUi } from '../../ui';

type Props = {
  definicao: Definicao;
  selecionado: string | null;
  aoSelecionar: (id: string) => void;
  aoMudar: (definicao: Definicao) => void;
};

// Coluna da esquerda: passos do rascunho (★ = início), ordem, exclusão e inclusão de passos.
export function ListaPassos({ definicao, selecionado, aoSelecionar, aoMudar }: Props) {
  const { cores } = useUi();
  const [escolhendoTipo, setEscolhendoTipo] = useState(false);
  const [removendo, setRemovendo] = useState<Passo | null>(null);

  const adicionar = (tipo: TipoPasso) => {
    const passo = novoPasso(tipo, definicao.passos);
    aoMudar({ inicio: definicao.inicio || passo.id, passos: [...definicao.passos, passo] });
    aoSelecionar(passo.id);
    setEscolhendoTipo(false);
  };

  const remover = () => {
    if (!removendo) return;
    aoMudar(removerPasso(definicao, removendo.id));
    setRemovendo(null);
  };

  const botaoPequeno = (rotulo: string, texto: string, acao: () => void, desabilitado = false) => (
    <button
      type="button"
      aria-label={rotulo}
      title={rotulo}
      disabled={desabilitado}
      onClick={(e) => {
        e.stopPropagation();
        acao();
      }}
      style={{ width: 32, height: 28, border: `1px solid ${cores.border}`, borderRadius: 6, background: cores.bgHover, color: cores.textMain, cursor: desabilitado ? 'default' : 'pointer', opacity: desabilitado ? 0.35 : 1, fontSize: 13, padding: 0 }}
    >
      {texto}
    </button>
  );

  const referencias = removendo ? referenciasPara(definicao, removendo.id) : [];

  return (
    <div style={{ border: `1px solid ${cores.border}`, borderRadius: 12, padding: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: cores.textMuted, padding: '4px 6px 8px', letterSpacing: 0.5 }}>PASSOS</div>
      {definicao.passos.map((p, i) => {
        const ativo = p.id === selecionado;
        const inicio = p.id === definicao.inicio;
        return (
          <div
            key={p.id}
            role="button"
            tabIndex={0}
            aria-current={ativo}
            onClick={() => aoSelecionar(p.id)}
            onKeyDown={(e) => e.key === 'Enter' && aoSelecionar(p.id)}
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 6px', borderRadius: 8, cursor: 'pointer', marginBottom: 2, backgroundColor: ativo ? cores.accent + '14' : 'transparent', border: `1px solid ${ativo ? cores.accent + '55' : 'transparent'}` }}
          >
            <span title={inicio ? 'Passo inicial' : undefined} style={{ width: 22, textAlign: 'center', fontSize: 12, fontWeight: 700, color: inicio ? cores.warning : cores.textMuted, flexShrink: 0 }}>
              {inicio ? '★' : i + 1}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: ativo ? cores.accentTexto : cores.textMain, overflowWrap: 'anywhere' }}>
                {p.nome || '(sem nome)'}
              </div>
              <div style={{ fontSize: 11, color: cores.textMuted }}>{NOMES_TIPO[p.tipo] ?? p.tipo}</div>
            </div>
          </div>
        );
      })}

      {/* Ações do passo selecionado (fora da lista para os nomes caberem inteiros) */}
      {(() => {
        const i = definicao.passos.findIndex((p) => p.id === selecionado);
        const p = definicao.passos[i];
        if (!p) return null;
        return (
          <div style={{ display: 'flex', gap: 2, justifyContent: 'center', padding: '6px 0', borderTop: `1px solid ${cores.border}`, marginTop: 6 }}>
            {botaoPequeno('Definir como início', '★', () => aoMudar({ ...definicao, inicio: p.id }), p.id === definicao.inicio)}
            {botaoPequeno('Subir', '↑', () => aoMudar(moverPasso(definicao, p.id, -1)), i === 0)}
            {botaoPequeno('Descer', '↓', () => aoMudar(moverPasso(definicao, p.id, 1)), i === definicao.passos.length - 1)}
            {botaoPequeno(`Excluir o passo ${p.nome}`, '✕', () => setRemovendo(p))}
          </div>
        );
      })()}

      {escolhendoTipo ? (
        <div style={{ marginTop: 8, borderTop: `1px solid ${cores.border}`, paddingTop: 8 }}>
          <div style={{ fontSize: 12, color: cores.textMuted, padding: '0 6px 6px' }}>Tipo do passo novo:</div>
          {TIPOS_PASSO.map((tipo) => (
            <button
              key={tipo}
              type="button"
              onClick={() => adicionar(tipo)}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '7px 8px', borderRadius: 8, border: 'none', background: 'none', cursor: 'pointer', color: cores.textMain }}
            >
              <span style={{ fontSize: 13, fontWeight: 600 }}>{NOMES_TIPO[tipo]}</span>
              <span style={{ display: 'block', fontSize: 11, color: cores.textMuted }}>{DESCRICOES_TIPO[tipo]}</span>
            </button>
          ))}
          <Botao variante="link" onClick={() => setEscolhendoTipo(false)}>Cancelar</Botao>
        </div>
      ) : (
        <Botao variante="secundario" onClick={() => setEscolhendoTipo(true)} style={{ width: '100%', marginTop: 8 }}>+ Adicionar passo</Botao>
      )}

      {removendo && (
        <Modal
          titulo="Excluir passo"
          subtitulo={removendo.nome}
          aoFechar={() => setRemovendo(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setRemovendo(null)}>Cancelar</Botao>
              <Botao variante="perigo" onClick={remover}>Excluir passo</Botao>
            </>
          }
        >
          <p style={{ marginTop: 0, fontSize: 14, color: cores.textMain }}>O passo sai do rascunho (o publicado só muda quando você publicar).</p>
          {referencias.length > 0 && (
            <p style={{ fontSize: 13, color: cores.warning }}>
              Estes passos seguem para ele e ficarão sem destino: <strong>{referencias.join(', ')}</strong>. A publicação vai acusar até você escolher outro destino.
            </p>
          )}
          {removendo.id === definicao.inicio && (
            <p style={{ fontSize: 13, color: cores.warning, marginBottom: 0 }}>Ele é o passo inicial: selecione outro passo e use ★ para torná-lo o início.</p>
          )}
        </Modal>
      )}
    </div>
  );
}
