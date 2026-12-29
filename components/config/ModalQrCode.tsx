import React, { useEffect, useState } from 'react';
import { api, formatarTelefone } from '../../lib/cliente';
import { Botao, Modal, useUi } from '../ui';

type Conexao = {
  status: 'DESCONECTADO' | 'AGUARDANDO_QR' | 'CONECTANDO' | 'CONECTADO' | 'ERRO';
  qr: string | null;
  numero: string | null;
  numeroCadastrado: string;
  divergente: boolean;
  erro: string | null;
};

const TEXTO_STATUS: Record<Conexao['status'], string> = {
  DESCONECTADO: 'Desconectado',
  AGUARDANDO_QR: 'Aguardando a leitura do QR Code',
  CONECTANDO: 'Conectando...',
  CONECTADO: 'Conectado',
  ERRO: 'Erro na conexão',
};

/** Conexão do WhatsApp comum por QR Code (só testes): abre a sessão e acompanha o estado a cada 2 s. */
export function ModalQrCode({ canal, aoFechar }: { canal: { id: number; nome: string }; aoFechar: () => void }) {
  const { cores, avisar } = useUi();
  const [conexao, setConexao] = useState<Conexao | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const base = `/api/canais/${canal.id}/qrcode`;

  useEffect(() => {
    let ativo = true;
    const iniciar = async () => {
      try {
        const r = await api<Conexao>(`${base}?acao=conectar`, { metodo: 'POST' });
        if (ativo) setConexao(r);
      } catch (e) {
        if (ativo) avisar((e as Error).message);
      }
    };
    const atualizar = async () => {
      const r = await api<Conexao>(base).catch(() => null);
      if (ativo && r) setConexao(r);
    };
    iniciar();
    const timer = setInterval(atualizar, 2000);
    return () => {
      ativo = false;
      clearInterval(timer);
    };
  }, [base, avisar]);

  const desconectar = async () => {
    if (!window.confirm('Desconectar este WhatsApp? O painel sai da conta (some de "Aparelhos conectados") e será preciso ler o QR Code de novo.')) return;
    setOcupado(true);
    try {
      setConexao(await api<Conexao>(`${base}?acao=desconectar`, { metodo: 'POST' }));
      avisar('WhatsApp desconectado.', 'ok');
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const reconectar = async () => {
    setOcupado(true);
    try {
      setConexao(await api<Conexao>(`${base}?acao=conectar`, { metodo: 'POST' }));
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const status = conexao?.status ?? 'CONECTANDO';
  const corStatus = status === 'CONECTADO' ? cores.success : status === 'ERRO' ? cores.danger : cores.warning;

  return (
    <Modal
      titulo="Conectar WhatsApp por QR Code"
      subtitulo={canal.nome}
      aoFechar={aoFechar}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>Fechar</Botao>
          {status === 'DESCONECTADO' || status === 'ERRO' ? (
            <Botao onClick={reconectar} disabled={ocupado}>Gerar QR Code</Botao>
          ) : (
            <Botao variante="perigo" onClick={desconectar} disabled={ocupado}>Desconectar</Botao>
          )}
        </>
      }
    >
      <p style={{ fontSize: 12, color: cores.warning, marginTop: 0 }}>
        Só para testes. O WhatsApp pode bloquear números que usam automação não oficial: use um chip secundário. Em produção use a 360dialog.
      </p>
      <p style={{ fontSize: 14, fontWeight: 600, color: corStatus }}>
        {TEXTO_STATUS[status]}
        {status === 'CONECTADO' && conexao?.numero ? ` como ${formatarTelefone(conexao.numero)}` : ''}
      </p>
      {conexao?.erro && <p style={{ fontSize: 12, color: cores.danger }}>{conexao.erro}</p>}
      {conexao?.divergente && (
        <p style={{ fontSize: 12, color: cores.warning }}>
          Atenção: o WhatsApp conectado não é o número cadastrado neste canal ({formatarTelefone(conexao.numeroCadastrado)}).
        </p>
      )}
      {status === 'AGUARDANDO_QR' && conexao?.qr && (
        <div style={{ textAlign: 'center' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={conexao.qr} alt="QR Code para conectar o WhatsApp" width={280} height={280} style={{ borderRadius: 8, background: '#fff' }} />
          <p style={{ fontSize: 12, color: cores.textMuted }}>
            No celular: WhatsApp → Configurações → Aparelhos conectados → Conectar um aparelho, e aponte para o código. Ele se renova sozinho.
          </p>
        </div>
      )}
      {status === 'CONECTADO' && (
        <p style={{ fontSize: 12, color: cores.textMuted, marginBottom: 0 }}>
          Quem está em Números autorizados entra direto no atendimento. Os demais aparecem em Mensagens só com nome e telefone, sem receber resposta nem ficar gravados, até você cadastrar. Grupos são ignorados. Teste escrevendo de outro celular: mensagens enviadas pelo próprio número conectado não entram.
        </p>
      )}
    </Modal>
  );
}
