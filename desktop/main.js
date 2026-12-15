// Aplicativo desktop do FutureChat (Electron).
// Abre o painel do servidor em uma janela própria, com ícone na bandeja,
// notificações do Windows, início automático e servidor configurável.
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const ID_APP = 'com.futurechat.desktop';
const PAGINA_ERRO = path.join(__dirname, 'paginas', 'erro.html');
const PAGINA_CONFIG = path.join(__dirname, 'paginas', 'configurar.html');
const ICONE = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

let janela = null;
let janelaConfig = null;
let bandeja = null;
let saindo = false;

// ---------------------------------------------------------------------
// Configuração (guardada em %APPDATA%\FutureChat\config.json)
// ---------------------------------------------------------------------
const arquivoConfig = () => path.join(app.getPath('userData'), 'config.json');

function lerConfig() {
  const padrao = JSON.parse(fs.readFileSync(path.join(__dirname, 'config-padrao.json'), 'utf8'));
  try {
    return { ...padrao, ...JSON.parse(fs.readFileSync(arquivoConfig(), 'utf8')) };
  } catch {
    return padrao;
  }
}

function salvarConfig(parcial) {
  const atual = lerConfig();
  fs.mkdirSync(path.dirname(arquivoConfig()), { recursive: true });
  fs.writeFileSync(arquivoConfig(), JSON.stringify({ ...atual, ...parcial }, null, 2));
}

function normalizarServidor(valor) {
  const url = new URL(String(valor || '').trim());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Use um endereço http:// ou https://');
  return url.origin;
}

const origemServidor = () => normalizarServidor(lerConfig().servidor);

// ---------------------------------------------------------------------
// Janela principal
// ---------------------------------------------------------------------
function criarJanela() {
  const { limites } = lerConfig();
  janela = new BrowserWindow({
    width: limites?.width || 1280,
    height: limites?.height || 800,
    x: limites?.x,
    y: limites?.y,
    minWidth: 900,
    minHeight: 600,
    title: 'FutureChat',
    icon: ICONE,
    backgroundColor: '#F4F6F9',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  if (limites?.maximizada) janela.maximize();

  // --oculto: aberto pelo "Iniciar com o Windows" → começa só na bandeja
  janela.once('ready-to-show', () => {
    if (!process.argv.includes('--oculto')) janela.show();
  });

  // Fechar a janela só esconde (continua recebendo notificações na bandeja)
  janela.on('close', (evento) => {
    salvarLimites();
    if (!saindo) {
      evento.preventDefault();
      janela.hide();
    }
  });

  // Servidor fora do ar → tela de erro local
  janela.webContents.on('did-fail-load', (_e, codigo, descricao, url, principal) => {
    if (!principal || codigo === -3 /* navegação cancelada */) return;
    janela.loadFile(PAGINA_ERRO, { query: { servidor: url, erro: descricao } });
  });

  // Links de outros sites abrem no navegador padrão
  janela.webContents.setWindowOpenHandler(({ url }) => {
    abrirExterno(url);
    return { action: 'deny' };
  });
  janela.webContents.on('will-navigate', (evento, url) => {
    if (!mesmoServidor(url)) {
      evento.preventDefault();
      abrirExterno(url);
    }
  });

  carregarPainel();
}

function carregarPainel() {
  try {
    janela.loadURL(origemServidor());
  } catch {
    janela.loadFile(PAGINA_CONFIG);
  }
}

function mesmoServidor(url) {
  if (url.startsWith('file://')) return true;
  try {
    return new URL(url).origin === origemServidor();
  } catch {
    return false;
  }
}

function abrirExterno(url) {
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) shell.openExternal(url);
}

function salvarLimites() {
  if (!janela || janela.isDestroyed() || janela.isMinimized()) return;
  salvarConfig({ limites: { ...janela.getNormalBounds(), maximizada: janela.isMaximized() } });
}

function mostrarJanela() {
  if (!janela) return criarJanela();
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

// ---------------------------------------------------------------------
// Configuração do servidor
// ---------------------------------------------------------------------
function abrirConfiguracao() {
  if (janelaConfig && !janelaConfig.isDestroyed()) return janelaConfig.focus();
  janelaConfig = new BrowserWindow({
    width: 460,
    height: 360,
    resizable: false,
    minimizable: false,
    maximizable: false,
    parent: janela?.isVisible() ? janela : undefined,
    modal: Boolean(janela?.isVisible()),
    title: 'Configurar servidor',
    icon: ICONE,
    backgroundColor: '#F4F6F9',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  janelaConfig.loadFile(PAGINA_CONFIG);
}

// Só as páginas locais do app podem trocar o servidor
const veioDePaginaLocal = (evento) => String(evento.senderFrame?.url || '').startsWith('file://');

ipcMain.handle('servidor:obter', () => lerConfig().servidor);
ipcMain.handle('servidor:salvar', (evento, valor) => {
  if (!veioDePaginaLocal(evento)) throw new Error('Não permitido');
  const servidor = normalizarServidor(valor);
  salvarConfig({ servidor });
  if (janelaConfig && !janelaConfig.isDestroyed()) janelaConfig.close();
  mostrarJanela();
  carregarPainel();
  return servidor;
});
ipcMain.handle('janela:tentar-novamente', (evento) => {
  if (veioDePaginaLocal(evento)) carregarPainel();
});
ipcMain.handle('janela:configurar', (evento) => {
  if (veioDePaginaLocal(evento)) abrirConfiguracao();
});

// ---------------------------------------------------------------------
// Bandeja do sistema e menu
// ---------------------------------------------------------------------
function criarBandeja() {
  bandeja = new Tray(nativeImage.createFromPath(ICONE));
  bandeja.setToolTip('FutureChat');
  bandeja.on('click', mostrarJanela);
  atualizarMenuBandeja();
}

function atualizarMenuBandeja() {
  const iniciaComWindows = app.getLoginItemSettings().openAtLogin;
  bandeja.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir FutureChat', click: mostrarJanela },
      { label: 'Recarregar', click: () => { mostrarJanela(); carregarPainel(); } },
      { type: 'separator' },
      { label: 'Configurar servidor...', click: abrirConfiguracao },
      {
        label: 'Iniciar com o Windows',
        type: 'checkbox',
        checked: iniciaComWindows,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--oculto'] });
          atualizarMenuBandeja();
        },
      },
      { type: 'separator' },
      { label: 'Sair', click: () => { saindo = true; app.quit(); } },
    ]),
  );
}

function criarMenuAplicacao() {
  // Menu escondido (aparece com Alt), mas mantém os atalhos de teclado
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'FutureChat',
        submenu: [
          { label: 'Configurar servidor...', click: abrirConfiguracao },
          { type: 'separator' },
          { label: 'Sair', accelerator: 'Ctrl+Q', click: () => { saindo = true; app.quit(); } },
        ],
      },
      { label: 'Editar', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
      {
        label: 'Exibir',
        submenu: [
          { role: 'reload', label: 'Recarregar' },
          { role: 'forceReload', label: 'Recarregar sem cache' },
          { type: 'separator' },
          { role: 'resetZoom', label: 'Tamanho normal' },
          { role: 'zoomIn', label: 'Aumentar' },
          { role: 'zoomOut', label: 'Diminuir' },
          { type: 'separator' },
          { role: 'togglefullscreen', label: 'Tela cheia' },
          { role: 'toggleDevTools', label: 'Ferramentas de desenvolvedor' },
        ],
      },
    ]),
  );
}

// ---------------------------------------------------------------------
// Versão .zip (sem instalador): na primeira execução cria os atalhos
// na Área de Trabalho e no Menu Iniciar, como um instalador faria.
// ---------------------------------------------------------------------
function criarAtalhosSeNecessario() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const config = lerConfig();
  if (config.atalhosEm === process.execPath) return;

  const destinos = [
    path.join(app.getPath('desktop'), 'FutureChat.lnk'),
    path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'FutureChat.lnk'),
  ];
  for (const atalho of destinos) {
    try {
      shell.writeShortcutLink(atalho, fs.existsSync(atalho) ? 'update' : 'create', {
        target: process.execPath,
        cwd: path.dirname(process.execPath),
        description: 'FutureChat - Painel de atendimento',
        icon: process.execPath,
        iconIndex: 0,
        appUserModelId: ID_APP,
      });
    } catch (erro) {
      console.error('Não foi possível criar o atalho', atalho, erro);
    }
  }
  salvarConfig({ atalhosEm: process.execPath });
}

// ---------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', mostrarJanela);
  app.setAppUserModelId(ID_APP); // necessário para notificações no Windows

  app.whenReady().then(() => {
    // Permissões: só notificações e área de transferência, e só para o servidor configurado
    session.defaultSession.setPermissionRequestHandler((wc, permissao, responder) => {
      const permitida = ['notifications', 'clipboard-sanitized-write', 'clipboard-read'].includes(permissao);
      responder(permitida && mesmoServidor(wc.getURL()));
    });

    criarAtalhosSeNecessario();
    criarMenuAplicacao();
    criarBandeja();
    criarJanela();
  });

  app.on('before-quit', () => {
    saindo = true;
    salvarLimites();
  });
  app.on('activate', mostrarJanela);
  app.on('window-all-closed', () => {
    // continua na bandeja
  });
}
