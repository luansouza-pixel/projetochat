import React, { useState } from 'react';
import { api, useDados } from '../../lib/cliente';
import type { Permissao } from '../../lib/permissoes';
import { useSessao } from '../Sessao';
import { Botao, Campo, Marcador, Modal, Painel, Selo, useUi } from '../ui';

type Perfil = { id: number; nome: string; descricao: string | null; permissoes: string[]; padrao: boolean; _count: { usuarios: number } };
type Catalogo = Record<string, { grupo: string; nome: string }>;
type Form = { id: number; nome: string; descricao: string; permissoes: string[]; padrao: boolean };

export function ConfigPerfis() {
  const { cores, isMobile, avisar } = useUi();
  const { pode } = useSessao();
  const { dados, erro, recarregar } = useDados<{ perfis: Perfil[]; catalogo: Catalogo }>('/api/perfis');
  const [form, setForm] = useState<Form | null>(null);

  const catalogo = dados?.catalogo || {};
  const grupos = Object.entries(catalogo).reduce<Record<string, [string, string][]>>((acc, [chave, p]) => {
    (acc[p.grupo] ||= []).push([chave, p.nome]);
    return acc;
  }, {});
  const somenteLeitura = Boolean(form?.padrao && form.nome === 'Administrador');

  const salvar = async () => {
    if (!form) return;
    try {
      const { id, nome, descricao, permissoes } = form;
      const corpo = { nome, descricao, permissoes };
      await api(id ? `/api/perfis/${id}` : '/api/perfis', { metodo: id ? 'PUT' : 'POST', corpo });
      avisar('Perfil salvo.', 'ok');
      setForm(null);
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  const excluir = async (p: Perfil) => {
    if (!window.confirm(`Excluir o perfil "${p.nome}"?`)) return;
    try {
      await api(`/api/perfis/${p.id}`, { metodo: 'DELETE' });
      recarregar();
    } catch (e) {
      avisar((e as Error).message);
    }
  };

  return (
    <Painel
      titulo="Perfis e Permissões"
      subtitulo="Crie perfis sob medida (ex: Vendedor da Loja, Financeiro). Você só pode conceder permissões que você mesmo possui."
      acao={<Botao onClick={() => setForm({ id: 0, nome: '', descricao: '', permissoes: [], padrao: false })}>+ Novo Perfil</Botao>}
    >
      {erro && <p style={{ color: cores.danger }}>{erro}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
        {(dados?.perfis || []).map((p) => (
          <div key={p.id} style={{ padding: 18, border: `1px solid ${cores.border}`, borderRadius: 12, backgroundColor: cores.bgHover }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
              <h3 style={{ margin: 0, fontSize: 16, color: cores.textMain }}>{p.nome}</h3>
              {p.padrao && <Selo cor={cores.accent}>Padrão</Selo>}
            </div>
            <p style={{ margin: '0 0 8px', fontSize: 13, color: cores.textMuted }}>{p.descricao || '—'}</p>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: cores.textMuted }}>
              {p.permissoes.length} permissões • {p._count.usuarios} usuário(s)
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <Botao variante="secundario" onClick={() => setForm({ id: p.id, nome: p.nome, descricao: p.descricao || '', permissoes: p.permissoes, padrao: p.padrao })}>
                {p.padrao && p.nome === 'Administrador' ? 'Ver' : 'Editar'}
              </Botao>
              {!p.padrao && <Botao variante="perigo" onClick={() => excluir(p)}>Excluir</Botao>}
            </div>
          </div>
        ))}
      </div>

      {form && (
        <Modal
          titulo={form.id ? `Perfil: ${form.nome}` : 'Novo Perfil'}
          subtitulo={somenteLeitura ? 'O Administrador padrão sempre tem acesso total.' : undefined}
          aoFechar={() => setForm(null)}
          largura={560}
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setForm(null)}>{somenteLeitura ? 'Fechar' : 'Cancelar'}</Botao>
              {!somenteLeitura && <Botao onClick={salvar}>Salvar</Botao>}
            </>
          }
        >
          <Campo rotulo="Nome" disabled={form.padrao} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          <Campo rotulo="Descrição" disabled={somenteLeitura} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
          {Object.entries(grupos).map(([grupo, itens]) => (
            <div key={grupo} style={{ marginTop: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: cores.textMuted, letterSpacing: 0.8, marginBottom: 2 }}>{grupo.toUpperCase()}</div>
              {itens.map(([chave, nome]) => (
                <div key={chave} style={{ opacity: !somenteLeitura && !pode(chave as Permissao) ? 0.5 : 1 }}>
                  <Marcador
                    rotulo={nome}
                    descricao={chave}
                    checked={form.permissoes.includes(chave)}
                    onChange={(marcado) => {
                      if (somenteLeitura || !pode(chave as Permissao)) return;
                      setForm({ ...form, permissoes: marcado ? [...form.permissoes, chave] : form.permissoes.filter((p) => p !== chave) });
                    }}
                  />
                </div>
              ))}
            </div>
          ))}
        </Modal>
      )}
    </Painel>
  );
}
