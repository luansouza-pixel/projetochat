// Paleta única do painel. As telas usam por useUi().cores; styles/globals.css usa as mesmas cores como variáveis.
// Cores em #RRGGBB: vários componentes acrescentam a transparência no fim (cor + '1F').

export function criarCores(escuro: boolean) {
  return {
    /** Fundo das áreas secundárias */
    bgScreen: escuro ? '#0B1120' : '#F8FAFC',
    /** Cartões, colunas e barras */
    bgPanel: escuro ? '#131C2E' : '#FFFFFF',
    /** Campos e botões secundários */
    bgHover: escuro ? '#1A2438' : '#F8FAFC',
    bgSubtle: escuro ? '#1E293B' : '#F1F5F9',
    bgSelecionado: escuro ? '#1B2B4B' : '#EFF6FF',
    textMain: escuro ? '#F1F5F9' : '#0F172A',
    textMuted: escuro ? '#9FB0C7' : '#5B6B82',
    border: escuro ? '#26334A' : '#E2E8F0',

    /** Primária: fundo de botões (texto branco) e bordas de destaque */
    accent: escuro ? '#2563EB' : '#1D4ED8',
    /** Primária usada em texto e ícones */
    accentTexto: escuro ? '#93C5FD' : '#1D4ED8',

    // Situações: usadas em texto, ícones e selos
    danger: escuro ? '#FCA5A5' : '#DC2626',
    success: escuro ? '#4ADE80' : '#15803D',
    warning: escuro ? '#FBBF24' : '#B45309',
    interno: escuro ? '#C4B5FD' : '#7C3AED',
    bot: escuro ? '#A5B4FC' : '#4338CA',

    // As mesmas situações como fundo cheio, com texto branco
    perigoFundo: '#DC2626',
    sucessoFundo: '#15803D',
    pendencia: '#B45309',
    internoFundo: '#7C3AED',

    bgChatUsuario: escuro ? '#2563EB' : '#1D4ED8',
    bgChatBot: escuro ? '#1E2547' : '#EEF2FF',
    bordaChatBot: escuro ? '#37427A' : '#C7D2FE',
    bgChatContato: escuro ? '#1A2438' : '#FFFFFF',
    bgNota: escuro ? '#3A2E0B' : '#FEF9C3',
    whatsapp: '#15803D',

    /** Cartão do Assistente de produtos */
    assistenteDe: escuro ? '#16233F' : '#EFF6FF',
    assistenteAte: escuro ? '#1E2247' : '#EEF2FF',
  };
}
export type Cores = ReturnType<typeof criarCores>;

/** "--bg-panel:#FFFFFF;--accent:#1D4ED8;…" */
export function variaveisCss(cores: Cores): string {
  return Object.entries(cores)
    .map(([nome, valor]) => `--${nome.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`)}:${valor}`)
    .join(';');
}

function luminancia(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre duas cores (1 a 21) */
export function contraste(a: string, b: string): number {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
}
