import React, { useState } from 'react';
import { api, formatarHora, useDados } from '../../lib/cliente';
import { formatarMoeda } from '../../lib/erp/mapear';
import { Icones } from '../Icones';
import { Botao, Mensagem, Modal, Selo, useUi } from '../ui';

type OrcamentoCliente = { id: number; numero: number; teste: boolean; clienteNome: string | null; totalNota: number | null; criadoEm: string; validoAte: string | null };

/** Orçamentos prontos do cliente da conversa: escolhe um e o PDF sai na conversa aberta */
export function ModalOrcamentosCliente({ conversaId, aoFechar, aoCriar, aoEnviar }: { conversaId: number; aoFechar: () => void; aoCriar: () => void; aoEnviar: () => void }) {
  const { cores, avisar } = useUi();
  const { dados, erro } = useDados<OrcamentoCliente[]>(`/api/conversas/${conversaId}/orcamentos`);
  const [enviando, setEnviando] = useState<number | null>(null);

  const enviar = async (o: OrcamentoCliente) => {
    setEnviando(o.id);
    try {
      await api(`/api/conversas/${conversaId}/orcamentos`, { corpo: { orcamentoId: o.id } });
      avisar(`Orçamento nº ${o.numero} enviado ao cliente.`, 'ok');
      aoEnviar();
      aoFechar();
    } catch (e) {
      avisar((e as Error).message);
      setEnviando(null);
    }
  };

  return (
    <Modal titulo="Enviar orçamento em PDF" subtitulo="Orçamentos deste cliente" aoFechar={aoFechar} largura={520} rodape={<Botao variante="secundario" onClick={aoCriar}>Criar orçamento</Botao>}>
      {erro && <p role="alert" style={{ color: cores.danger, fontSize: 13, margin: 0 }}>{erro}</p>}
      {!erro && !dados && <Mensagem>Carregando...</Mensagem>}
      {dados?.length === 0 && <Mensagem>Este cliente ainda não tem orçamento.</Mensagem>}
      {dados?.map((o) => (
        <div key={o.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: `1px solid ${cores.border}` }}>
          <span style={{ color: cores.accentTexto, display: 'flex' }}>{Icones.documento}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="fc-num" style={{ fontWeight: 600, fontSize: 14, color: cores.textMain, display: 'flex', gap: 8, alignItems: 'center' }}>
              Nº {o.numero} {o.teste && <Selo cor={cores.warning}>TESTE</Selo>}
            </div>
            <div className="fc-num fc-elipse" style={{ fontSize: 12, color: cores.textMuted }}>
              {[o.clienteNome, formatarHora(o.criadoEm), o.validoAte && `válido até ${new Date(o.validoAte).toLocaleDateString('pt-BR')}`].filter(Boolean).join(' · ')}
            </div>
          </div>
          <strong className="fc-num" style={{ fontWeight: 600, fontSize: 14, color: cores.textMain }}>{o.totalNota === null ? '-' : formatarMoeda(o.totalNota)}</strong>
          <Botao onClick={() => enviar(o)} disabled={enviando !== null}>{enviando === o.id ? 'Enviando...' : 'Enviar'}</Botao>
        </div>
      ))}
    </Modal>
  );
}
