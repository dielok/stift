const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

let mainWindow;
const authorizedFiles = new Set();
let knownFilesPath;
const markdownFilters = [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }];

function sendMenuAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('stift:menu', action);
}

async function loadKnownFiles() {
  try {
    const known = JSON.parse(await fs.readFile(knownFilesPath, 'utf8'));
    if (Array.isArray(known)) known.filter(item => typeof item === 'string').forEach(item => authorizedFiles.add(item));
  } catch { /* First launch: no saved file list yet. */ }
}

async function rememberFile(filePath) {
  authorizedFiles.add(filePath);
  await fs.mkdir(path.dirname(knownFilesPath), { recursive: true });
  await fs.writeFile(knownFilesPath, JSON.stringify([...authorizedFiles]), 'utf8');
}

function createMenu() {
  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Datei',
      submenu: [
        { label: 'Neue Notiz', accelerator: 'CmdOrCtrl+N', click: () => sendMenuAction('new') },
        { label: 'Öffnen …', accelerator: 'CmdOrCtrl+O', click: () => sendMenuAction('open') },
        { type: 'separator' },
        { label: 'Speichern', accelerator: 'CmdOrCtrl+S', click: () => sendMenuAction('save') },
        { label: 'Speichern unter …', accelerator: 'CmdOrCtrl+Shift+S', click: () => sendMenuAction('save-as') },
      ],
    },
    { label: 'Bearbeiten', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Ansicht', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 680,
    minHeight: 520,
    title: 'Stift',
    backgroundColor: '#f4f4f2',
    icon: path.join(__dirname, 'build', 'stift.png'),
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

ipcMain.handle('stift:open-markdown', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Markdown-Dokument öffnen',
    properties: ['openFile'],
    filters: markdownFilters,
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };
  const filePath = result.filePaths[0];
  try {
    const content = await fs.readFile(filePath, 'utf8');
    await rememberFile(filePath);
    return { canceled: false, filePath, content };
  } catch (error) {
    dialog.showErrorBox('Datei konnte nicht geöffnet werden', error.message);
    return { canceled: true };
  }
});

ipcMain.handle('stift:save-markdown', async (_event, request = {}) => {
  if (typeof request.content !== 'string') throw new TypeError('Dokumentinhalt muss Text sein.');
  let filePath = typeof request.filePath === 'string' && authorizedFiles.has(request.filePath)
    ? request.filePath
    : null;

  if (!filePath) {
    const suggestedName = typeof request.suggestedName === 'string'
      ? request.suggestedName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 80)
      : 'Notiz';
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Markdown-Dokument speichern',
      defaultPath: `${suggestedName || 'Notiz'}.md`,
      filters: markdownFilters,
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    filePath = result.filePath;
  }

  try {
    await fs.writeFile(filePath, request.content, 'utf8');
    await rememberFile(filePath);
    return { canceled: false, filePath };
  } catch (error) {
    dialog.showErrorBox('Datei konnte nicht gespeichert werden', error.message);
    return { canceled: true };
  }
});

ipcMain.on('stift:set-title', (event, title) => {
  if (event.sender !== mainWindow?.webContents) return;
  const safeTitle = typeof title === 'string' ? title.replace(/[\r\n]/g, '').slice(0, 120) : '';
  mainWindow.setTitle(safeTitle ? `${safeTitle} — Stift` : 'Stift');
});

app.whenReady().then(async () => {
  app.setName('Stift');
  knownFilesPath = path.join(app.getPath('userData'), 'known-markdown-files.json');
  await loadKnownFiles();
  if (process.platform === 'darwin') app.dock.setIcon(nativeImage.createFromPath(path.join(__dirname, 'build', 'stift.png')));
  createMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
