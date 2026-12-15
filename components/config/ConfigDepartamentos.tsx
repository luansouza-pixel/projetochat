import React, { useState } from 'react';
import { api, useDados } from '../../lib/cliente';
import { Botao, Campo, Celula, Modal, Painel, Selo, Tabela, useUi } from '../ui';

type Departamento = { id: number; nome: string; ativo: boolean; _count: { usuarios: number } };

export function ConfigDepartamentos() {
  const { cores, avisar } = useUi();
  const { dados, erro, recarregar } = useDados<Departamento[]>('/api/departamentos');
  const [form, setForm] = useState<{ id: number; nome: string } | null>(null);

  const salvar = async () => {
    if (!form) return;
    try {
      await api(form.id ? `/api/departamentos/${form.id}` : '/api/departamentos', { metodo: form.id ? 'PUT' : 'POST', corpo: { nome: form.nome } });
      avisar('Departamento salvo.', 'ok');
      setForm(null);
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const alternar = async (d: Departamento) => {
    try {
      await api(`/api/departamentos/${d.id}`, { metodo: 'PUT', corpo: { ativo: !d.ativo } });
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  return (
    <Painel titulo="Departamentos" subtitulo="Filas de atendimento. O bot direciona o cliente e os usuários atendem as filas dos seus departamentos." acao={<Botao onClick={() => setForm({ id: 0, nome: '' })}>+ Novo Departamento</Botao>}>
      {erro && <p style={{ color: cores.danger }}>{erro}</p>}
      <Tabela larguraMinima={420} colunas={[{ titulo: 'DEPARTAMENTO' }, { titulo: 'USUÁRIOS' }, { titulo: 'STATUS' }, { titulo: 'AÇÕES', alinhar: 'right' }]}>
        {(dados || []).map((d) => (
          <tr key={d.id}>
            <Celula><strong>{d.nome}</strong></Celula>
            <Celula>{d._count.usuarios}</Celula>
            <Celula><Selo cor={d.ativo ? cores.success : cores.danger}>{d.ativo ? 'Ativo' : 'Inativo'}</Selo></Celula>
            <Celula alinhar="right">
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <Botao variante="secundario" onClick={() => setForm({ id: d.id, nome: d.nome })}>Renomear</Botao>
                <Botao variante={d.ativo ? 'perigo' : 'secundario'} onClick={() => alternar(d)}>{d.ativo ? 'Desativar' : 'Ativar'}</Botao>
              </div>
            </Celula>
          </tr>
        ))}
      </Tabela>

      {form && (
        <Modal
          titulo={form.id ? 'Renomear Departamento' : 'Novo Departamento'}
          aoFechar={() => setForm(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setForm(null)}>Cancelar</Botao>
              <Botao onClick={salvar}>Salvar</Botao>
            </>
          }
        >
          <Campo rotulo="Nome" autoFocus value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && salvar()} />
        </Modal>
      )}
    </Painel>
  );
}
