import React, { useEffect, useState } from 'react';
import { api, formatarTelefone, useDados } from '../../lib/cliente';
import { Botao, Campo, Mensagem, Modal, Selo, useUi } from '../ui';

type Contato = { contatoId: number; nome: string; telefone: string; doOrcamento: boolean };

/** Escolhe para qual contato (cadastrado e com conversa) o PDF vai */
export function ModalEnviarOrcamento({ id, numero, aoFechar }: { id: number; numero: number; aoFechar: () => void }) {
  const { cores, avisar } = useUi();
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const [enviando, setEnviando] = useState<number | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setTermo(busca.trim()), 300);
    return () => clearTimeout(t);
  }, [busca]);
  const { dados, erro } = useDados<Contato[]>(`/api/orcamentos/${id}/enviar?busca=${encodeURIComponent(termo)}`);

  const enviar = async (c: Contato) => {
    setEnviando(c.contatoId);
    try {
      await api(`/api/orcamentos/${id}/enviar`, { corpo: { contatoId: c.contatoId } });
      avisar(`Orçamento nº ${numero} na fila de envio para ${c.nome}.`, 'ok');
      aoFechar();
    } catch (e) {
      avisar((e as Error).message);
      setEnviando(null);
    }
  };

  return (
    <Modal titulo={`Enviar orçamento nº ${numero}`} subtitulo="O PDF vai na conversa de WhatsApp do contato escolhido" aoFechar={aoFechar} largura={520}>
      <Campo autoFocus aria-label="Buscar contato" placeholder="Nome ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
      {erro && <p role="alert" style={{ color: cores.danger, fontSize: 13, margin: 0 }}>{erro}</p>}
      {!erro && !dados && <Mensagem>Carregando...</Mensagem>}
      {dados?.length === 0 && <Mensagem>{termo ? 'Nenhum contato encontrado.' : 'Nenhum contato cadastrado tem conversa ainda. O contato precisa estar em Números autorizados e já ter escrito para o WhatsApp da empresa.'}</Mensagem>}
      {dados?.map((c) => (
        <div key={c.contatoId} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: `1px solid ${cores.border}` }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14, color: cores.textMain }}>
              <span className="fc-elipse">{c.nome}</span>
              {c.doOrcamento && <Selo cor={cores.accentTexto}>Deste orçamento</Selo>}
            </div>
            <div className="fc-num" style={{ fontSize: 12, color: cores.textMuted }}>{formatarTelefone(c.telefone)}</div>
          </div>
          <Botao onClick={() => enviar(c)} disabled={enviando !== null}>{enviando === c.contatoId ? 'Enviando...' : 'Enviar'}</Botao>
        </div>
      ))}
    </Modal>
  );
}
