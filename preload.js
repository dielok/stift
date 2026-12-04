const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stift', {
  openMarkdown: () => ipcRenderer.invoke('stift:open-markdown'),
  saveMarkdown: (request) => ipcRenderer.invoke('stift:save-markdown', request),
  getDatabaseInfo: () => ipcRenderer.invoke('stift:database-info'),
  loadDatabase: () => ipcRenderer.invoke('stift:database-load'),
  saveDatabase: (documents) => ipcRenderer.invoke('stift:database-save', documents),
  getStartupState: () => ipcRenderer.invoke('stift:startup-state'),
  finishClosing: (request) => ipcRenderer.invoke('stift:finish-closing', request),
  onPrepareClose: (callback) => {
    if (typeof callback === 'function') ipcRenderer.on('stift:prepare-close', () => callback());
  },
  onCloseFailed: (callback) => {
    if (typeof callback === 'function') ipcRenderer.on('stift:close-failed', (_event, message) => callback(message));
  },
  chooseDatabaseLocation: () => ipcRenderer.invoke('stift:database-choose-location'),
  showError: (message) => ipcRenderer.invoke('stift:show-error', message),
  setDarkMode: (enabled) => ipcRenderer.invoke('stift:set-dark-mode', enabled === true),
  setTitle: (title) => ipcRenderer.send('stift:set-title', title),
  onMenu: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('stift:menu', (_event, action) => callback(action));
  },
});
