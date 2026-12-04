const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stift', {
  openMarkdown: () => ipcRenderer.invoke('stift:open-markdown'),
  saveMarkdown: (request) => ipcRenderer.invoke('stift:save-markdown', request),
  setTitle: (title) => ipcRenderer.send('stift:set-title', title),
  onMenu: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('stift:menu', (_event, action) => callback(action));
  },
});
