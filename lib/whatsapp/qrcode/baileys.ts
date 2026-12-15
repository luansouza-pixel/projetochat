import type { FabricaSocket, SocketWhatsApp } from './sessao';

// Fábrica real do socket do WhatsApp comum (biblioteca Baileys, não oficial).
// Fica isolada para os testes usarem um socket falso (configurarSessoes({ fabrica })).

const loggerSilencioso = {
  level: 'silent',
  child() {
    return loggerSilencioso;
  },
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
};

export const fabricaBaileys: FabricaSocket = async (pasta) => {
  // (renomeado: não é hook do React, apesar do prefixo "use")
  const { default: makeWASocket, useMultiFileAuthState: estadoEmArquivos, Browsers } = await import('baileys');
  const { state, saveCreds } = await estadoEmArquivos(pasta);
  const sock = makeWASocket({
    auth: state,
    logger: loggerSilencioso,
    browser: Browsers.windows('FutureChat (testes)'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  return { sock: sock as unknown as SocketWhatsApp, salvarCredenciais: saveCreds };
};
