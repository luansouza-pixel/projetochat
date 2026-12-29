import React, { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { criarCores, variaveisCss, type Cores } from '../lib/tema';
import { Icones } from './Icones';

// Paleta em lib/tema.ts; classes compartilhadas em styles/globals.css
export { criarCores, type Cores };

type Aviso = { id: number; texto: string; tipo: 'erro' | 'ok' };

type Ui = {
  cores: Cores;
  temaEscuro: boolean;
  alternarTema: () => void;
  isMobile: boolean;
  avisar: (texto: string, tipo?: 'erro' | 'ok') => void;
};

const UiContext = createContext<Ui | null>(null);

export function useUi() {
  const ui = useContext(UiContext);
  if (!ui) throw new Error('useUi fora do UiProvider');
  return ui;
}

// Tema salvo no navegador e largura da tela, lidos como "stores" externas (sem setState em efeito)
const ouvintesTema = new Set<() => void>();
const lerTemaEscuro = () => localStorage.getItem('tema') === 'escuro';
const assinarTema = (avisar: () => void) => {
  ouvintesTema.add(avisar);
  return () => {
    ouvintesTema.delete(avisar);
  };
};
const assinarLargura = (avisar: () => void) => {
  window.addEventListener('resize', avisar);
  return () => window.removeEventListener('resize', avisar);
};

export function UiProvider({ children }: { children: React.ReactNode }) {
  const temaEscuro = useSyncExternalStore(assinarTema, lerTemaEscuro, () => false);
  const isMobile = useSyncExternalStore(assinarLargura, () => window.innerWidth <= 768, () => false);
  const [avisos, setAvisos] = useState<Aviso[]>([]);

  const alternarTema = useCallback(() => {
    localStorage.setItem('tema', lerTemaEscuro() ? 'claro' : 'escuro');
    ouvintesTema.forEach((avisar) => avisar());
  }, []);

  const avisar = useCallback((texto: string, tipo: 'erro' | 'ok' = 'erro') => {
    const id = Date.now() + Math.random();
    setAvisos((lista) => [...lista, { id, texto, tipo }]);
    setTimeout(() => setAvisos((lista) => lista.filter((a) => a.id !== id)), 4500);
  }, []);

  const cores = criarCores(temaEscuro);

  return (
    <UiContext.Provider value={{ cores, temaEscuro, alternarTema, isMobile, avisar }}>
      <style>{`:root{${variaveisCss(cores)};color-scheme:${temaEscuro ? 'dark' : 'light'}}`}</style>
      {children}
      {/* no topo e no meio: embaixo cobriria o campo de mensagem e o botão de enviar */}
      <div role="status" style={{ position: 'fixed', top: 14, left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', gap: 8, zIndex: 2000, width: 'max-content', maxWidth: 'min(360px, calc(100vw - 32px))' }}>
        {avisos.map((a) => (
          <div
            key={a.id}
            role="status"
            style={{ padding: '12px 16px', borderRadius: 10, backgroundColor: a.tipo === 'erro' ? cores.perigoFundo : cores.sucessoFundo, color: '#FFF', fontSize: 13, fontWeight: 600, boxShadow: 'var(--sombra-flutuante)' }}
          >
            {a.texto}
          </div>
        ))}
      </div>
    </UiContext.Provider>
  );
}

// ==========================================
// COMPONENTES BÁSICOS
// ==========================================

type VarianteBotao = 'primario' | 'secundario' | 'perigo' | 'sucesso' | 'link';

export function Botao({ variante = 'primario', style, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variante?: VarianteBotao }) {
  const { cores } = useUi();
  const base: React.CSSProperties = {
    padding: '9px 16px',
    borderRadius: 8,
    fontWeight: 600,
    fontSize: 13,
    cursor: props.disabled ? 'not-allowed' : 'pointer',
    opacity: props.disabled ? 0.6 : 1,
    border: 'none',
  };
  const variantes: Record<VarianteBotao, React.CSSProperties> = {
    primario: { backgroundColor: cores.accent, color: '#FFF' },
    sucesso: { backgroundColor: cores.sucessoFundo, color: '#FFF' },
    perigo: { backgroundColor: 'transparent', color: cores.danger, border: `1px solid ${cores.danger}55` },
    secundario: { backgroundColor: cores.bgPanel, color: cores.textMain, border: `1px solid ${cores.border}` },
    link: { background: 'none', color: cores.accentTexto, padding: '4px 6px' },
  };
  return <button type="button" {...props} className={`fc-botao ${props.className ?? ''}`} style={{ ...base, ...variantes[variante], ...style }} />;
}

export function estiloCampo(cores: Cores): React.CSSProperties {
  return {
    width: '100%',
    boxSizing: 'border-box',
    padding: '10px 12px',
    border: `1px solid ${cores.border}`,
    borderRadius: 8,
    backgroundColor: cores.bgHover,
    color: cores.textMain,
    fontSize: 14,
  };
}

function Rotulo({ texto, children }: { texto?: string; children: React.ReactNode }) {
  const { cores } = useUi();
  return (
    <label style={{ display: 'block', marginBottom: 12 }}>
      {texto && <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: cores.textMuted, marginBottom: 4 }}>{texto}</span>}
      {children}
    </label>
  );
}

export function Campo({ rotulo, style, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { rotulo?: string }) {
  const { cores } = useUi();
  return (
    <Rotulo texto={rotulo}>
      <input {...props} style={{ ...estiloCampo(cores), ...style }} />
    </Rotulo>
  );
}

export function Selecao({ rotulo, style, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { rotulo?: string }) {
  const { cores } = useUi();
  return (
    <Rotulo texto={rotulo}>
      <select {...props} style={{ ...estiloCampo(cores), ...style }}>
        {children}
      </select>
    </Rotulo>
  );
}

export function AreaTexto({ rotulo, style, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { rotulo?: string }) {
  const { cores } = useUi();
  return (
    <Rotulo texto={rotulo}>
      <textarea {...props} style={{ ...estiloCampo(cores), resize: 'vertical', fontFamily: 'inherit', ...style }} />
    </Rotulo>
  );
}

export function Marcador({ rotulo, checked, onChange, descricao }: { rotulo: string; checked: boolean; onChange: (v: boolean) => void; descricao?: string }) {
  const { cores } = useUi();
  return (
    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', padding: '6px 0', fontSize: 13, color: cores.textMain }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ marginTop: 2, accentColor: cores.accentTexto }} />
      <span>
        {rotulo}
        {descricao && <span style={{ display: 'block', color: cores.textMuted, fontSize: 12 }}>{descricao}</span>}
      </span>
    </label>
  );
}

export function Selo({ cor, children }: { cor: string; children: React.ReactNode }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 6, backgroundColor: cor + '1A', color: cor, fontSize: 11, fontWeight: 600, lineHeight: 1.5, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  );
}

export function Modal({ titulo, subtitulo, aoFechar, children, largura = 440, rodape }: {
  titulo: string;
  subtitulo?: string;
  aoFechar: () => void;
  children: React.ReactNode;
  largura?: number;
  rodape?: React.ReactNode;
}) {
  const { cores } = useUi();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aoFechar]);

  return (
    <div
      onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999, padding: 16 }}
    >
      <div role="dialog" aria-label={titulo} style={{ backgroundColor: cores.bgPanel, borderRadius: 16, width: '100%', maxWidth: largura, maxHeight: '88vh', border: `1px solid ${cores.border}`, display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: 'var(--sombra-flutuante)' }}>
        <div style={{ padding: '18px 24px', borderBottom: `1px solid ${cores.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, color: cores.textMain }}>{titulo}</h2>
            {subtitulo && <span style={{ fontSize: 12, color: cores.textMuted }}>{subtitulo}</span>}
          </div>
          <button type="button" aria-label="Fechar" onClick={aoFechar} style={{ background: 'none', border: 'none', color: cores.textMuted, cursor: 'pointer', display: 'flex' }}>
            {Icones.fechar}
          </button>
        </div>
        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1 }}>{children}</div>
        {rodape && <div style={{ padding: '14px 24px', borderTop: `1px solid ${cores.border}`, display: 'flex', gap: 10, justifyContent: 'flex-end' }}>{rodape}</div>}
      </div>
    </div>
  );
}

export function Painel({ titulo, subtitulo, acao, children }: { titulo: string; subtitulo?: React.ReactNode; acao?: React.ReactNode; children: React.ReactNode }) {
  const { cores } = useUi();
  return (
    <div className="fc-cartao" style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ color: cores.textMain, fontSize: 18, margin: 0 }}>{titulo}</h2>
          {subtitulo && <div style={{ fontSize: 13, color: cores.textMuted, marginTop: 4 }}>{subtitulo}</div>}
        </div>
        {acao}
      </div>
      {children}
    </div>
  );
}

export function Tabela({ colunas, children, larguraMinima = 520 }: { colunas: { titulo: string; alinhar?: 'right' }[]; children: React.ReactNode; larguraMinima?: number }) {
  const { cores } = useUi();
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', minWidth: larguraMinima, borderCollapse: 'collapse', textAlign: 'left' }}>
        <thead>
          <tr style={{ borderBottom: `1px solid ${cores.border}`, backgroundColor: cores.bgScreen }}>
            {colunas.map((c) => (
              <th key={c.titulo} style={{ padding: '9px 12px', color: cores.textMuted, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, textAlign: c.alinhar || 'left' }}>{c.titulo}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Celula({ children, alinhar }: { children: React.ReactNode; alinhar?: 'right' }) {
  const { cores } = useUi();
  return <td style={{ padding: 12, borderBottom: `1px solid ${cores.border}`, color: cores.textMain, fontSize: 14, textAlign: alinhar || 'left' }}>{children}</td>;
}

export function Mensagem({ children }: { children: React.ReactNode }) {
  const { cores } = useUi();
  return <p style={{ color: cores.textMuted, fontSize: 13, textAlign: 'center', padding: '24px 0', margin: 0 }}>{children}</p>;
}
