import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/cliente';
import type { Permissao } from '../lib/permissoes';

export type DadosSessao = {
  usuario: { id: number; nome: string; email: string; superAdmin: boolean; empresaId: number | null };
  perfil: string | null;
  permissoes: Permissao[];
  empresa: { id: number; nome: string; plano: string } | null;
  filiais: { id: number; nome: string; codigo: string; matriz: boolean }[];
  empresas?: { id: number; nome: string }[];
};

type ValorSessao = {
  sessao: DadosSessao;
  pode: (permissao: Permissao) => boolean;
  recarregar: () => Promise<void>;
  trocarEmpresa: (empresaId: number) => Promise<void>;
  sair: () => Promise<void>;
};

const SessaoContext = createContext<ValorSessao | null>(null);

export function useSessao() {
  const valor = useContext(SessaoContext);
  if (!valor) throw new Error('useSessao fora do SessaoProvider');
  return valor;
}

export function SessaoProvider({ children, carregando }: { children: React.ReactNode; carregando: React.ReactNode }) {
  const [sessao, setSessao] = useState<DadosSessao | null>(null);

  const recarregar = useCallback(async () => {
    setSessao(await api<DadosSessao>('/api/auth/me'));
  }, []);

  useEffect(() => {
    api<DadosSessao>('/api/auth/me')
      .then(setSessao)
      .catch(() => undefined); // 401 já redireciona para /login
  }, []);

  const trocarEmpresa = useCallback(async (empresaId: number) => {
    await api('/api/auth/empresa', { corpo: { empresaId } });
    // recarrega a página inteira para limpar dados da empresa anterior
    window.location.reload();
  }, []);

  const sair = useCallback(async () => {
    await api('/api/auth/logout', { metodo: 'POST' }).catch(() => undefined);
    window.location.href = '/login';
  }, []);

  if (!sessao) return <>{carregando}</>;

  const permissoes = new Set(sessao.permissoes);
  return (
    <SessaoContext.Provider value={{ sessao, pode: (p) => permissoes.has(p), recarregar, trocarEmpresa, sair }}>
      {children}
    </SessaoContext.Provider>
  );
}
