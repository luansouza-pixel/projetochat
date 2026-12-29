import React, { useState } from 'react';
import { formatarHora, useDados } from '../../lib/cliente';
import { AreaTexto, Botao, Modal, Selecao, useUi } from '../ui';
import type { UsuarioResumo } from './tipos';

type Historico = {
  id: number;
  conversas: {
    id: number;
    protocolo: string;
    status: string;
    resumo: string | null;
    abertaEm: string;
    finalizadaEm: string | null;
    operador: { nome: string } | null;
    mensagens: { id: number; texto: string | null; origem: string; criadoEm: string; autor: { nome: string } | null }[];
  }[];
};

export function ModalHistorico({ contatoId, titulo, aoFechar }: { contatoId: number; titulo: string; aoFechar: () => void }) {
  const { cores } = useUi();
  const [filtroData, setFiltroData] = useState('');
  const { dados, carregando, erro } = useDados<Historico>(`/api/contatos/${contatoId}`);

  const lista = (dados?.conversas || []).filter((h) => !filtroData || h.abertaEm.slice(0, 10) === filtroData);

  return (
    <Modal titulo="Histórico de Atendimentos" subtitulo={titulo} aoFechar={aoFechar} largura={580}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: cores.textMuted }}>Filtrar por data:</label>
        <input
          type="date"
          value={filtroData}
          onChange={(e) => setFiltroData(e.target.value)}
          style={{ padding: '6px 10px', borderRadius: 8, border: `1px solid ${cores.border}`, backgroundColor: cores.bgPanel, color: cores.textMain, fontSize: 13 }}
        />
        {filtroData && <Botao variante="link" onClick={() => setFiltroData('')}>Limpar</Botao>}
      </div>

      {carregando && <p style={{ color: cores.textMuted }}>Carregando...</p>}
      {erro && <p style={{ color: cores.danger }}>{erro}</p>}
      {!carregando && lista.length === 0 && (
        <p style={{ textAlign: 'center', color: cores.textMuted, fontSize: 14, padding: '32px 0' }}>Nenhum atendimento anterior encontrado para este filtro.</p>
      )}
      {lista.map((item) => (
        <div key={item.id} style={{ marginBottom: 16, padding: 16, borderRadius: 12, border: `1px solid ${cores.border}`, backgroundColor: cores.bgHover }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 12 }}>
            <strong style={{ color: cores.accentTexto }}>
              #{item.protocolo} • {new Date(item.abertaEm).toLocaleDateString('pt-BR')}
            </strong>
            <span style={{ color: cores.success, fontWeight: 600 }}>Finalizado</span>
          </div>
          <p style={{ margin: '0 0 12px 0', fontSize: 13, color: cores.textMain }}>
            <strong>Resumo:</strong> {item.resumo || '—'} (Operador: {item.operador?.nome || '—'})
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 10, borderTop: `1px solid ${cores.border}` }}>
            {item.mensagens
              .filter((m) => m.origem !== 'SISTEMA')
              .map((m) => (
                <div key={m.id} style={{ fontSize: 12, color: cores.textMuted }}>
                  <strong style={{ color: cores.textMain }}>{m.autor?.nome || (m.origem === 'CONTATO' ? 'Cliente' : 'Bot')}</strong> ({formatarHora(m.criadoEm)}): {m.texto}
                </div>
              ))}
          </div>
        </div>
      ))}
    </Modal>
  );
}

export function ModalTransferir({ aoFechar, aoConfirmar }: { aoFechar: () => void; aoConfirmar: (destino: { departamentoId?: number; operadorId?: number }) => void }) {
  const departamentos = useDados<{ id: number; nome: string; ativo: boolean }[]>('/api/departamentos');
  const operadores = useDados<UsuarioResumo[]>('/api/usuarios');
  const [departamentoId, setDepartamentoId] = useState('');
  const [operadorId, setOperadorId] = useState('');

  return (
    <Modal
      titulo="Transferir conversa"
      aoFechar={aoFechar}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
          <Botao
            disabled={!departamentoId && !operadorId}
            onClick={() => aoConfirmar({ departamentoId: departamentoId ? Number(departamentoId) : undefined, operadorId: operadorId ? Number(operadorId) : undefined })}
          >
            Transferir
          </Botao>
        </>
      }
    >
      <Selecao rotulo="Departamento" value={departamentoId} onChange={(e) => setDepartamentoId(e.target.value)}>
        <option value="">— manter / nenhum —</option>
        {(departamentos.dados || []).filter((d) => d.ativo).map((d) => (
          <option key={d.id} value={d.id}>{d.nome}</option>
        ))}
      </Selecao>
      <Selecao rotulo="Operador (opcional — sem operador a conversa volta para a fila)" value={operadorId} onChange={(e) => setOperadorId(e.target.value)}>
        <option value="">— fila do departamento —</option>
        {(operadores.dados || []).filter((o) => o.ativo).map((o) => (
          <option key={o.id} value={o.id}>{o.nome}</option>
        ))}
      </Selecao>
    </Modal>
  );
}

export function ModalFinalizar({ aoFechar, aoConfirmar }: { aoFechar: () => void; aoConfirmar: (resumo: string) => void }) {
  const [resumo, setResumo] = useState('');
  return (
    <Modal
      titulo="Finalizar atendimento"
      aoFechar={aoFechar}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
          <Botao variante="sucesso" onClick={() => aoConfirmar(resumo)}>Finalizar</Botao>
        </>
      }
    >
      <AreaTexto rotulo="Resumo do atendimento (aparece no histórico do cliente)" rows={4} value={resumo} onChange={(e) => setResumo(e.target.value)} />
    </Modal>
  );
}
