import React, { useState } from 'react';
import { api, useDados } from '../../lib/cliente';
import { useSessao } from '../Sessao';
import { Botao, Campo, Celula, Marcador, Modal, Painel, Selecao, Selo, Tabela, useUi } from '../ui';

type Usuario = {
  id: number;
  nome: string;
  email: string;
  ativo: boolean;
  todasFiliais: boolean;
  codVendSankhya: number | null;
  ultimoAcesso: string | null;
  perfil: { id: number; nome: string } | null;
  filiais: number[];
  departamentos: number[];
};
type Form = { id: number; nome: string; email: string; senha: string; perfilId: string; todasFiliais: boolean; filiais: number[]; departamentos: number[]; codVendSankhya: string };

const VAZIO: Form = { id: 0, nome: '', email: '', senha: '', perfilId: '', todasFiliais: true, filiais: [], departamentos: [], codVendSankhya: '' };

function alternarItem(lista: number[], id: number) {
  return lista.includes(id) ? lista.filter((i) => i !== id) : [...lista, id];
}

export function ConfigUsuarios() {
  const { cores, avisar } = useUi();
  const { sessao } = useSessao();
  const usuarios = useDados<Usuario[]>('/api/usuarios');
  const perfis = useDados<{ perfis: { id: number; nome: string }[] }>('/api/perfis');
  const departamentos = useDados<{ id: number; nome: string }[]>('/api/departamentos');
  const [form, setForm] = useState<Form | null>(null);

  const salvar = async () => {
    if (!form) return;
    try {
      const { id, senha, perfilId, codVendSankhya, ...resto } = form;
      const corpo = { ...resto, perfilId: perfilId ? Number(perfilId) : undefined, codVendSankhya: codVendSankhya ? Number(codVendSankhya) : null, ...(senha ? { senha } : {}) };
      await api(id ? `/api/usuarios/${id}` : '/api/usuarios', { metodo: id ? 'PUT' : 'POST', corpo });
      avisar('Usuário salvo.', 'ok');
      setForm(null);
      usuarios.recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const alternarStatus = async (u: Usuario) => {
    try {
      await api(`/api/usuarios/${u.id}`, { metodo: 'PUT', corpo: { ativo: !u.ativo } });
      usuarios.recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const nomeDep = new Map((departamentos.dados || []).map((d) => [d.id, d.nome]));

  return (
    <Painel titulo="Usuários" subtitulo="O perfil define o que cada um pode fazer; filiais e departamentos definem o que cada um enxerga." acao={<Botao onClick={() => setForm(VAZIO)}>+ Cadastrar Usuário</Botao>}>
      {usuarios.erro && <p style={{ color: cores.danger }}>{usuarios.erro}</p>}
      <Tabela colunas={[{ titulo: 'USUÁRIO' }, { titulo: 'PERFIL' }, { titulo: 'ACESSO' }, { titulo: 'STATUS' }, { titulo: 'AÇÕES', alinhar: 'right' }]}>
        {(usuarios.dados || []).map((u) => (
          <tr key={u.id}>
            <Celula>
              <div style={{ fontWeight: 600 }}>{u.nome}</div>
              <div style={{ color: cores.textMuted, fontSize: 12 }}>{u.email}</div>
            </Celula>
            <Celula>{u.perfil?.nome || '-'}</Celula>
            <Celula>
              <div style={{ fontSize: 12 }}>{u.todasFiliais ? 'Todas as filiais' : `${u.filiais.length} filial(is)`}</div>
              <div style={{ fontSize: 12, color: cores.textMuted }}>{u.departamentos.map((d) => nomeDep.get(d)).filter(Boolean).join(', ') || 'Todos os departamentos'}</div>
            </Celula>
            <Celula><Selo cor={u.ativo ? cores.success : cores.danger}>{u.ativo ? 'Ativo' : 'Inativo'}</Selo></Celula>
            <Celula alinhar="right">
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <Botao
                  variante="secundario"
                  onClick={() => setForm({ id: u.id, nome: u.nome, email: u.email, senha: '', perfilId: u.perfil ? String(u.perfil.id) : '', todasFiliais: u.todasFiliais, filiais: u.filiais, departamentos: u.departamentos, codVendSankhya: u.codVendSankhya ? String(u.codVendSankhya) : '' })}
                >
                  Editar
                </Botao>
                {u.id !== sessao.usuario.id && <Botao variante={u.ativo ? 'perigo' : 'secundario'} onClick={() => alternarStatus(u)}>{u.ativo ? 'Desativar' : 'Ativar'}</Botao>}
              </div>
            </Celula>
          </tr>
        ))}
      </Tabela>

      {form && (
        <Modal
          titulo={form.id ? 'Editar Usuário' : 'Cadastrar Usuário'}
          aoFechar={() => setForm(null)}
          largura={520}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setForm(null)}>Cancelar</Botao>
              <Botao onClick={salvar}>Salvar</Botao>
            </>
          }
        >
          <Campo rotulo="Nome" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          <Campo rotulo="E-mail (login)" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Campo
            rotulo={form.id ? 'Nova senha (deixe em branco para manter)' : 'Senha inicial (mín. 8, letras e números)'}
            type="password"
            autoComplete="new-password"
            value={form.senha}
            onChange={(e) => setForm({ ...form, senha: e.target.value })}
          />
          <Selecao rotulo="Perfil de acesso" value={form.perfilId} onChange={(e) => setForm({ ...form, perfilId: e.target.value })}>
            <option value="">Selecione...</option>
            {(perfis.dados?.perfis || []).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </Selecao>
          <Campo rotulo="Código de vendedor no Sankhya (CODVEND, opcional)" inputMode="numeric" value={form.codVendSankhya} onChange={(e) => setForm({ ...form, codVendSankhya: e.target.value.replace(/\D/g, '') })} />

          <div style={{ fontSize: 12, fontWeight: 600, color: cores.textMuted, margin: '6px 0 4px' }}>Filiais que pode acessar</div>
          <Marcador rotulo="Todas as filiais (inclusive as futuras)" checked={form.todasFiliais} onChange={(v) => setForm({ ...form, todasFiliais: v })} />
          {!form.todasFiliais && (
            <div style={{ paddingLeft: 22 }}>
              {sessao.filiais.map((f) => (
                <Marcador key={f.id} rotulo={f.nome} checked={form.filiais.includes(f.id)} onChange={() => setForm({ ...form, filiais: alternarItem(form.filiais, f.id) })} />
              ))}
            </div>
          )}

          <div style={{ fontSize: 12, fontWeight: 600, color: cores.textMuted, margin: '12px 0 4px' }}>Departamentos (filas que atende — vazio = todas)</div>
          {(departamentos.dados || []).map((d) => (
            <Marcador key={d.id} rotulo={d.nome} checked={form.departamentos.includes(d.id)} onChange={() => setForm({ ...form, departamentos: alternarItem(form.departamentos, d.id) })} />
          ))}
        </Modal>
      )}
    </Painel>
  );
}
