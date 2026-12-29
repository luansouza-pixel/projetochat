import React, { useState } from 'react';
import { api, formatarHora, formatarTelefone, useDados } from '../../lib/cliente';
import { useSessao } from '../Sessao';
import { Botao, Campo, Marcador, Modal, Selecao, useUi } from '../ui';
import { Avatar } from './Identidade';

type NaoCadastrado = { canalId: number; telefone: string; nome: string | null; quantidade: number; ultimaEm: string };
type Cadastrado = { conversaId: number | null; status: 'BOT' | 'FILA' | 'ATIVO' | 'FINALIZADO' | null };

/** Quem escreveu para o canal QR Code sem cadastro: cadastra e abre a conversa, ou ignora */
export function NaoCadastrados({ aoCadastrar }: { aoCadastrar: (r: Cadastrado) => void }) {
  const { cores, avisar } = useUi();
  const { sessao } = useSessao();
  const { dados, recarregar } = useDados<NaoCadastrado[]>('/api/nao-cadastrados', 5000);
  const [aberto, setAberto] = useState<NaoCadastrado | null>(null);
  const [form, setForm] = useState({ nome: '', filialId: '', assistente: false });
  const [ocupado, setOcupado] = useState(false);

  if (!dados?.length && !aberto) return null;

  const abrir = (n: NaoCadastrado) => {
    setForm({ nome: n.nome ?? '', filialId: '', assistente: false });
    setAberto(n);
  };

  const agir = async (acao: 'cadastrar' | 'ignorar') => {
    if (!aberto) return;
    setOcupado(true);
    try {
      const { canalId, telefone } = aberto;
      const corpo = acao === 'ignorar' ? { acao, canalId, telefone } : { acao, canalId, telefone, nome: form.nome, filialId: form.filialId ? Number(form.filialId) : null, assistente: form.assistente };
      const r = await api<Cadastrado>('/api/nao-cadastrados', { corpo });
      setAberto(null);
      recarregar();
      if (acao === 'cadastrar') {
        avisar('Número cadastrado. As mensagens já estão na conversa.', 'ok');
        aoCadastrar(r);
      }
    } catch (e) {
      avisar((e as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <section aria-label="Números não cadastrados" style={{ borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgHover }}>
      <h2 style={{ margin: 0, padding: '10px 14px 2px', fontSize: 12, fontWeight: 600, color: cores.warning }}>Não cadastrados: sem resposta até você cadastrar</h2>
      {(dados ?? []).map((n) => (
        <div key={`${n.canalId}:${n.telefone}`} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 14px' }}>
          <Avatar nome={n.nome || '?'} whatsapp tamanho={36} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="fc-elipse" style={{ fontWeight: 600, fontSize: 14, color: cores.textMain }}>{n.nome || formatarTelefone(n.telefone)}</div>
            <div className="fc-num fc-elipse" style={{ fontSize: 12, color: cores.textMuted }}>
              {n.quantidade === 1 ? '1 mensagem' : `${n.quantidade} mensagens`} · {formatarHora(n.ultimaEm)}
            </div>
          </div>
          <Botao variante="secundario" onClick={() => abrir(n)}>Cadastrar</Botao>
        </div>
      ))}

      {aberto && (
        <Modal
          titulo="Cadastrar e atender"
          subtitulo={formatarTelefone(aberto.telefone)}
          aoFechar={() => setAberto(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => agir('ignorar')} disabled={ocupado}>Ignorar contato</Botao>
              <Botao onClick={() => agir('cadastrar')} disabled={ocupado || !form.nome.trim()}>{ocupado ? 'Salvando...' : 'Cadastrar e atender'}</Botao>
            </>
          }
        >
          <p style={{ margin: '0 0 14px', fontSize: 13, color: cores.textMuted }}>
            O número entra em Números autorizados, sem código de ativação, e passa a receber respostas do bot, com preços e estoque.
          </p>
          <Campo rotulo="Nome" value={form.nome} maxLength={150} autoFocus onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          <Selecao rotulo="Filial (define a tabela de preço)" value={form.filialId} onChange={(e) => setForm({ ...form, filialId: e.target.value })}>
            <option value="">Nenhuma: o preço não aparece</option>
            {sessao.filiais.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </Selecao>
          <Marcador rotulo="Assistente de IA" descricao="Responde o que a pessoa escrever, quando o fluxo tiver esse passo." checked={form.assistente} onChange={(assistente) => setForm({ ...form, assistente })} />
        </Modal>
      )}
    </section>
  );
}
