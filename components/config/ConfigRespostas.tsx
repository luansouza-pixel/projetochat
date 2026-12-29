import React, { useState } from 'react';
import { api, useDados } from '../../lib/cliente';
import type { RespostaRapida } from '../../lib/respostasRapidas';
import { AreaTexto, Botao, Campo, Celula, Mensagem, Modal, Painel, Tabela, useUi } from '../ui';

export function ConfigRespostas() {
  const { cores, avisar } = useUi();
  const { dados, erro, recarregar } = useDados<RespostaRapida[]>('/api/respostas-rapidas');
  const [form, setForm] = useState<RespostaRapida | null>(null);
  const [excluir, setExcluir] = useState<RespostaRapida | null>(null);
  const nova = () => setForm({ id: 0, atalho: '', texto: '' });

  const executar = async (acao: () => Promise<unknown>, sucesso: string) => {
    try {
      await acao();
      avisar(sucesso, 'ok');
      setForm(null);
      setExcluir(null);
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };
  const salvar = () =>
    form && executar(() => api(form.id ? `/api/respostas-rapidas/${form.id}` : '/api/respostas-rapidas', { metodo: form.id ? 'PUT' : 'POST', corpo: { atalho: form.atalho, texto: form.texto } }), 'Resposta salva.');

  return (
    <Painel titulo="Respostas rápidas" subtitulo="No chat, o atendente digita / e escolhe. O texto vai para o campo de mensagem, onde ainda pode ser ajustado." acao={<Botao onClick={nova}>+ Nova resposta</Botao>}>
      {erro && <p style={{ color: cores.danger }}>{erro}</p>}
      {dados?.length === 0 && <Mensagem>Nenhuma resposta cadastrada. Comece pelas perguntas que mais se repetem, como prazo de entrega e formas de pagamento.</Mensagem>}
      {!!dados?.length && (
        <Tabela larguraMinima={460} colunas={[{ titulo: 'ATALHO' }, { titulo: 'TEXTO' }, { titulo: 'AÇÕES', alinhar: 'right' }]}>
          {dados.map((r) => (
            <tr key={r.id}>
              <Celula><strong style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>/{r.atalho}</strong></Celula>
              <Celula><span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'pre-wrap' }}>{r.texto}</span></Celula>
              <Celula alinhar="right">
                <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  <Botao variante="secundario" onClick={() => setForm(r)}>Editar</Botao>
                  <Botao variante="perigo" onClick={() => setExcluir(r)}>Excluir</Botao>
                </div>
              </Celula>
            </tr>
          ))}
        </Tabela>
      )}

      {form && (
        <Modal
          titulo={form.id ? 'Editar resposta' : 'Nova resposta'}
          aoFechar={() => setForm(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setForm(null)}>Cancelar</Botao>
              <Botao onClick={salvar} disabled={!form.atalho.trim() || !form.texto.trim()}>Salvar</Botao>
            </>
          }
        >
          <Campo rotulo="Atalho (sem espaços nem acentos)" autoFocus placeholder="prazo" maxLength={31} value={form.atalho} onChange={(e) => setForm({ ...form, atalho: e.target.value })} />
          <AreaTexto rotulo="Texto" rows={5} maxLength={2000} value={form.texto} onChange={(e) => setForm({ ...form, texto: e.target.value })} />
        </Modal>
      )}
      {excluir && (
        <Modal
          titulo="Excluir resposta"
          aoFechar={() => setExcluir(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setExcluir(null)}>Cancelar</Botao>
              <Botao variante="perigo" onClick={() => executar(() => api(`/api/respostas-rapidas/${excluir.id}`, { metodo: 'DELETE' }), 'Resposta excluída.')}>Excluir</Botao>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: 14, color: cores.textMain }}>A resposta <strong>/{excluir.atalho}</strong> some para toda a equipe.</p>
        </Modal>
      )}
    </Painel>
  );
}
