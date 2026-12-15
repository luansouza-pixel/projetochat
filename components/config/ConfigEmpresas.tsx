import React, { useState } from 'react';
import { api, useDados } from '../../lib/cliente';
import { useSessao } from '../Sessao';
import { Botao, Campo, Modal, Painel, Selo, useUi } from '../ui';

type Empresa = { id: number; nome: string; cnpj: string; plano: string; ativa: boolean; _count: { filiais: number; canais: number; usuarios: number } };

const VAZIO = { nome: '', cnpj: '', numeroWpp: '', plano: 'FutureChat Pro' };

// Somente o super admin da plataforma vê esta tela.
export function ConfigEmpresas() {
  const { cores, isMobile, avisar } = useUi();
  const { sessao, trocarEmpresa } = useSessao();
  const { dados, carregando, erro, recarregar } = useDados<Empresa[]>('/api/empresas');
  const [form, setForm] = useState<typeof VAZIO | null>(null);

  const salvar = async () => {
    if (!form) return;
    try {
      await api('/api/empresas', { corpo: form });
      avisar('Empresa cadastrada com matriz e perfis padrão.', 'ok');
      setForm(null);
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const alternar = async (emp: Empresa) => {
    try {
      await api(`/api/empresas/${emp.id}`, { metodo: 'PUT', corpo: { ativa: !emp.ativa } });
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  return (
    <Painel titulo="Empresas Cadastradas" subtitulo="Cada empresa tem suas filiais, números, usuários e dados isolados." acao={<Botao onClick={() => setForm(VAZIO)}>+ Cadastrar Empresa</Botao>}>
      {carregando && <p style={{ color: cores.textMuted }}>Buscando...</p>}
      {erro && <p style={{ color: cores.danger }}>{erro}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 }}>
        {(dados || []).map((emp) => {
          const emUso = sessao.empresa?.id === emp.id;
          return (
            <div key={emp.id} style={{ padding: 18, border: `1px solid ${emUso ? cores.accent : cores.border}`, borderRadius: 12, backgroundColor: cores.bgHover }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                <h3 style={{ margin: 0, fontSize: 16, color: cores.textMain }}>{emp.nome}</h3>
                <Selo cor={emp.ativa ? cores.success : cores.danger}>{emp.ativa ? 'Ativa' : 'Inativa'}</Selo>
              </div>
              <p style={{ margin: '0 0 4px 0', fontSize: 13, color: cores.textMuted }}><strong>CNPJ:</strong> {emp.cnpj}</p>
              <p style={{ margin: '0 0 12px 0', fontSize: 13, color: cores.textMuted }}>
                {emp._count.filiais} filiais • {emp._count.canais} números • {emp._count.usuarios} usuários
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <Botao variante={emUso ? 'secundario' : 'primario'} disabled={emUso} onClick={() => trocarEmpresa(emp.id)}>
                  {emUso ? 'Em uso' : 'Acessar'}
                </Botao>
                <Botao variante={emp.ativa ? 'perigo' : 'secundario'} onClick={() => alternar(emp)}>{emp.ativa ? 'Desativar' : 'Ativar'}</Botao>
              </div>
            </div>
          );
        })}
      </div>

      {form && (
        <Modal
          titulo="Cadastrar Empresa"
          aoFechar={() => setForm(null)}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setForm(null)}>Cancelar</Botao>
              <Botao onClick={salvar}>Salvar</Botao>
            </>
          }
        >
          <Campo rotulo="Nome da empresa" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          <Campo rotulo="CNPJ" value={form.cnpj} onChange={(e) => setForm({ ...form, cnpj: e.target.value })} />
          <Campo rotulo="Plano" value={form.plano} onChange={(e) => setForm({ ...form, plano: e.target.value })} />
          <Campo rotulo="WhatsApp principal (opcional)" placeholder="5511999999999" value={form.numeroWpp} onChange={(e) => setForm({ ...form, numeroWpp: e.target.value })} />
        </Modal>
      )}
    </Painel>
  );
}
