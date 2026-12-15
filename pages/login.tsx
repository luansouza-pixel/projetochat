import React, { useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { api } from '../lib/cliente';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [entrando, setEntrando] = useState(false);

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    setEntrando(true);
    try {
      await api('/api/auth/login', { corpo: { email, senha } });
      const voltar = typeof router.query.voltar === 'string' && router.query.voltar.startsWith('/') && !router.query.voltar.startsWith('//') ? router.query.voltar : '/';
      window.location.href = voltar;
    } catch (falha) {
      setErro((falha as Error).message);
      setEntrando(false);
    }
  };

  const campo: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '12px 14px', border: '1px solid #E2E8F0', borderRadius: 10, fontSize: 14, outline: 'none', backgroundColor: '#F8FAFC', color: '#0F172A', marginBottom: 14 };

  return (
    <>
      <Head>
        <title>Entrar • FutureChat</title>
      </Head>
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4F6F9', fontFamily: 'system-ui, -apple-system, sans-serif', padding: 16 }}>
        <form onSubmit={entrar} style={{ width: '100%', maxWidth: 380, backgroundColor: '#FFF', borderRadius: 16, border: '1px solid #E2E8F0', padding: 32, boxShadow: '0 10px 30px rgba(15,23,42,0.06)' }}>
          <h1 style={{ fontSize: 26, fontWeight: 900, color: '#007AFF', margin: '0 0 4px', letterSpacing: -0.5 }}>FutureChat</h1>
          <p style={{ color: '#64748B', fontSize: 14, margin: '0 0 24px' }}>Entre com seu e-mail e senha.</p>

          <label htmlFor="email" style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>E-mail</label>
          <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} style={{ ...campo, marginTop: 4 }} />

          <label htmlFor="senha" style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>Senha</label>
          <input id="senha" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} style={{ ...campo, marginTop: 4 }} />

          {erro && <p role="alert" style={{ color: '#FF453A', fontSize: 13, margin: '0 0 14px' }}>{erro}</p>}

          <button type="submit" disabled={entrando} style={{ width: '100%', padding: 13, borderRadius: 10, border: 'none', backgroundColor: '#007AFF', color: '#FFF', fontWeight: 700, fontSize: 15, cursor: 'pointer', opacity: entrando ? 0.7 : 1 }}>
            {entrando ? 'Entrando...' : 'Entrar'}
          </button>
        </form>
      </div>
    </>
  );
}
