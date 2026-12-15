// Guarda o evento "beforeinstallprompt" do navegador para oferecer a instalação do PWA
// quando o usuário clicar em "Instalar aplicativo". O evento dispara cedo, por isso
// iniciarCapturaInstalacao() é chamado no _app.
import { useSyncExternalStore } from 'react';

type EventoInstalacao = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let promptPendente: EventoInstalacao | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

export function iniciarCapturaInstalacao() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // mostramos nosso próprio botão
    promptPendente = e as EventoInstalacao;
    avisar();
  });
  window.addEventListener('appinstalled', () => {
    promptPendente = null;
    avisar();
  });
}

export function usePodeInstalarPwa() {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => {
        ouvintes.delete(f);
      };
    },
    () => promptPendente !== null,
    () => false,
  );
}

/** Abre a janela de instalação do navegador. Retorna true se o usuário aceitou. */
export async function instalarPwa() {
  if (!promptPendente) return false;
  const evento = promptPendente;
  await evento.prompt();
  const { outcome } = await evento.userChoice;
  promptPendente = null;
  avisar();
  return outcome === 'accepted';
}

/** true quando já está rodando como app (PWA instalado ou app desktop) */
export function rodandoComoApp() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window as unknown as { futurechatDesktop?: unknown }).futurechatDesktop)
  );
}
