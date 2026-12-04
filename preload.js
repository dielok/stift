const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stift', {
  openMarkdown: () => ipcRenderer.invoke('stift:open-markdown'),
  saveMarkdown: (request) => ipcRenderer.invoke('stift:save-markdown', request),
  getDatabaseInfo: () => ipcRenderer.invoke('stift:database-info'),
  loadDatabase: () => ipcRenderer.invoke('stift:database-load'),
  saveDatabase: (documents) => ipcRenderer.invoke('stift:database-save', documents),
  chooseDatabaseLocation: () => ipcRenderer.invoke('stift:database-choose-location'),
  showError: (message) => ipcRenderer.invoke('stift:show-error', message),
  setDarkMode: (enabled) => ipcRenderer.invoke('stift:set-dark-mode', enabled === true),
  setTitle: (title) => ipcRenderer.send('stift:set-title', title),
  onMenu: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('stift:menu', (_event, action) => callback(action));
  },
});
