import { Head, Html, Main, NextScript } from 'next/document';

export default function Documento() {
  return (
    <Html lang="pt-BR">
      <Head>
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/icons/icone.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="theme-color" content="#007AFF" />
        <meta name="application-name" content="FutureChat" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="FutureChat" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="description" content="Painel de atendimento omnichannel" />
      </Head>
      <body style={{ margin: 0 }}>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
