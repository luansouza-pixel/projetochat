import React from 'react';
import { Icones } from '../Icones';
import { Selo, useUi } from '../ui';
import type { ConversaLista } from './tipos';

// Quem é o cliente e quem está atendendo: usado na lista de conversas e no cabeçalho do chat.

/** Iniciais do primeiro e do último nome */
const iniciais = (nome: string) => {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? '?') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
};

export function Avatar({ nome, whatsapp = false, interno = false, tamanho = 40 }: { nome: string; whatsapp?: boolean; interno?: boolean; tamanho?: number }) {
  const { cores } = useUi();
  const cor = interno ? cores.interno : cores.accentTexto;
  return (
    <div style={{ position: 'relative', width: tamanho, height: tamanho, flexShrink: 0 }}>
      <div style={{ width: '100%', height: '100%', borderRadius: '50%', backgroundColor: cor + '1A', color: cor, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: tamanho * 0.35 }}>
        {iniciais(nome)}
      </div>
      {whatsapp && (
        <span title="WhatsApp" style={{ position: 'absolute', right: -3, bottom: -3, width: 18, height: 18, boxSizing: 'border-box', borderRadius: '50%', backgroundColor: cores.whatsapp, color: '#FFF', border: `2px solid ${cores.bgPanel}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {Icones.whatsapp}
        </span>
      )}
    </div>
  );
}

/** "Humano · você" ou "Humano · Ana" */
export const rotuloHumano = (operador: ConversaLista['operador'], meuId: number) => `Humano${operador ? ` · ${operador.id === meuId ? 'você' : operador.nome.split(' ')[0]}` : ''}`;

/** Situação real da conversa: quem atende e se há orçamento pendente */
export function SelosConversa({ conversa, meuId, semAtendente = false }: {
  conversa: Pick<ConversaLista, 'status' | 'operador' | 'aguardandoOrcamento'>;
  meuId: number;
  /** No cabeçalho do chat, quem atende já aparece no controle do bot */
  semAtendente?: boolean;
}) {
  const { cores } = useUi();
  const { status, operador } = conversa;
  return (
    <>
      {status === 'BOT' && !semAtendente && <Selo cor={cores.bot}>{Icones.robo} Bot ativo</Selo>}
      {status === 'FILA' && <Selo cor={cores.warning}>{Icones.relogio} Na fila</Selo>}
      {status === 'ATIVO' && !semAtendente && <Selo cor={cores.success}>{Icones.humano} {rotuloHumano(operador, meuId)}</Selo>}
      {status === 'FINALIZADO' && <Selo cor={cores.textMuted}>Finalizado</Selo>}
      {conversa.aguardandoOrcamento && <Selo cor={cores.warning}>Aguardando orçamento</Selo>}
    </>
  );
}
