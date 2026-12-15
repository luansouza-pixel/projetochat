// Ponte segura entre as páginas e o processo principal (sem expor Node.js às páginas).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('futurechatDesktop', {
  desktop: true,
  // Usados pelas páginas locais (configuração do servidor e tela de erro)
  obterServidor: () => ipcRenderer.invoke('servidor:obter'),
  salvarServidor: (url) => ipcRenderer.invoke('servidor:salvar', url),
  tentarNovamente: () => ipcRenderer.invoke('janela:tentar-novamente'),
  abrirConfiguracao: () => ipcRenderer.invoke('janela:configurar'),
});
