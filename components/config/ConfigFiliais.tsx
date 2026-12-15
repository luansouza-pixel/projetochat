import React, { useState } from 'react';
import { api, useDados } from '../../lib/cliente';
import { useSessao } from '../Sessao';
import { Botao, Campo, Celula, Modal, Painel, Selo, Tabela, useUi } from '../ui';

type Filial = { id: number; nome: string; codigo: string; cnpj: string | null; cidade: string | null; uf: string | null; endereco: string | null; matriz: boolean; ativa: boolean; _count: { canais: number; usuarios: number } };
type Form = { id: number; nome: string; codigo: string; cnpj: string; cidade: string; uf: string; endereco: string };

const VAZIO: Form = { id: 0, nome: '', codigo: '', cnpj: '', cidade: '', uf: '', endereco: '' };

export function ConfigFiliais() {
  const { cores, avisar } = useUi();
  const { recarregar: recarregarSessao } = useSessao();
  const { dados, erro, recarregar } = useDados<Filial[]>('/api/filiais');
  const [form, setForm] = useState<Form | null>(null);

  const salvar = async () => {
    if (!form) return;
    try {
      const { id, ...corpo } = form;
      await api(id ? `/api/filiais/${id}` : '/api/filiais', { metodo: id ? 'PUT' : 'POST', corpo });
      avisar('Filial salva.', 'ok');
      setForm(null);
      recarregar();
      recarregarSessao();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const alternar = async (f: Filial) => {
    try {
      await api(`/api/filiais/${f.id}`, { metodo: 'PUT', corpo: { ativa: !f.ativa } });
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  return (
    <Painel
      titulo="Filiais"
      subtitulo="O código da filial é o identificador usado pela aplicação de estoque para informar o saldo de cada loja."
      acao={<Botao onClick={() => setForm(VAZIO)}>+ Nova Filial</Botao>}
    >
      {erro && <p style={{ color: cores.danger }}>{erro}</p>}
      <Tabela colunas={[{ titulo: 'FILIAL' }, { titulo: 'CÓDIGO' }, { titulo: 'CIDADE' }, { titulo: 'USO' }, { titulo: 'STATUS' }, { titulo: 'AÇÕES', alinhar: 'right' }]}>
        {(dados || []).map((f) => (
          <tr key={f.id}>
            <Celula>
              <strong>{f.nome}</strong> {f.matriz && <Selo cor={cores.accent}>Matriz</Selo>}
            </Celula>
            <Celula><code>{f.codigo}</code></Celula>
            <Celula>{[f.cidade, f.uf].filter(Boolean).join(' / ') || '-'}</Celula>
            <Celula>{f._count.canais} números • {f._count.usuarios} usuários restritos</Celula>
            <Celula><Selo cor={f.ativa ? cores.success : cores.danger}>{f.ativa ? 'Ativa' : 'Inativa'}</Selo></Celula>
            <Celula alinhar="right">
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <Botao variante="secundario" onClick={() => setForm({ id: f.id, nome: f.nome, codigo: f.codigo, cnpj: f.cnpj || '', cidade: f.cidade || '', uf: f.uf || '', endereco: f.endereco || '' })}>Editar</Botao>
                {!f.matriz && <Botao variante={f.ativa ? 'perigo' : 'secundario'} onClick={() => alternar(f)}>{f.ativa ? 'Desativar' : 'Ativar'}</Botao>}
              </div>
            </Celula>
          </tr>
        ))}
      </Tabela>

      {form && (
        <Modal
          titulo={form.id ? 'Editar Filial' : 'Nova Filial'}
          aoFechar={() => setForm(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setForm(null)}>Cancelar</Botao>
              <Botao onClick={salvar}>Salvar</Botao>
            </>
          }
        >
          <Campo rotulo="Nome" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          <Campo rotulo="Código (igual ao do sistema de estoque/ERP)" value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} />
          <Campo rotulo="CNPJ" value={form.cnpj} onChange={(e) => setForm({ ...form, cnpj: e.target.value })} />
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}><Campo rotulo="Cidade" value={form.cidade} onChange={(e) => setForm({ ...form, cidade: e.target.value })} /></div>
            <div style={{ width: 80 }}><Campo rotulo="UF" maxLength={2} value={form.uf} onChange={(e) => setForm({ ...form, uf: e.target.value })} /></div>
          </div>
          <Campo rotulo="Endereço" value={form.endereco} onChange={(e) => setForm({ ...form, endereco: e.target.value })} />
        </Modal>
      )}
    </Painel>
  );
}
