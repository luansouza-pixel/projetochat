import { useEffect } from 'react';
import type { AppProps } from 'next/app';
import Head from 'next/head';
import '@fontsource-variable/inter/wght.css';
import '../styles/globals.css';
import { iniciarCapturaInstalacao } from '../lib/instalacao';

export default function App({ Component, pageProps }: AppProps) {
  // Registra o service worker (necessário para instalar como aplicativo e para a tela offline)
  useEffect(() => {
    iniciarCapturaInstalacao();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((erro) => console.warn('Service worker não registrado', erro));
    }
  }, []);

  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </Head>
      <Component {...pageProps} />
    </>
  );
}
