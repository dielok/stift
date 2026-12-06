const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, safeStorage } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

let mainWindow;
let closeRequestPending = false;
let allowWindowClose = false;
let isQuitting = false;
let resumeDocumentId = null;
let quitCleanupStarted = false;
let allowQuitAfterCleanup = false;
const authorizedFiles = new Set();
let knownFilesPath;
let databasePath;
let databaseSettingsPath;
let databaseWriteQueue = Promise.resolve();
let appearanceSettingsPath;
let darkMode = false;
const markdownFilters = [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }];
const databaseHeader = Buffer.from('STIFT-ENCRYPTED-DB-1\n', 'utf8');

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

async function requireDatabaseEncryption() {
  if (typeof safeStorage.isAsyncEncryptionAvailable !== 'function'
    || typeof safeStorage.encryptStringAsync !== 'function'
    || typeof safeStorage.decryptStringAsync !== 'function') {
    throw new Error('Diese Electron-Version unterstützt die benötigte sichere Verschlüsselung nicht.');
  }
  if (!await safeStorage.isAsyncEncryptionAvailable()) {
    throw new Error('Der System-Schlüsselbund ist nicht verfügbar. Die Datenbank wurde nicht geöffnet oder gespeichert.');
  }
  const backend = safeStorage.getSelectedStorageBackend?.();
  if (backend === 'basic_text') {
    throw new Error('Es ist kein sicherer System-Schlüsselbund verfügbar. Richte auf Linux GNOME Keyring oder KWallet ein und starte Stift erneut.');
  }
  return backend || 'System-Schlüsselbund';
}

function normalizeDatabaseDocs(value) {
  if (!Array.isArray(value)) throw new TypeError('Die Datenbank muss eine Dokumentliste enthalten.');
  return value.map((doc) => {
    if (!doc || typeof doc !== 'object' || typeof doc.id !== 'string' || typeof doc.body !== 'string') {
      throw new TypeError('Die Datenbank enthält ein ungültiges Dokument.');
    }
    return {
      id: doc.id,
      body: doc.body,
      updated: Number.isFinite(Number(doc.updated)) ? Number(doc.updated) : Date.now(),
      createdAt: Number.isFinite(Number(doc.createdAt)) ? Number(doc.createdAt) : (Number.isFinite(Number(doc.updated)) ? Number(doc.updated) : Date.now()),
      filePath: typeof doc.filePath === 'string' ? doc.filePath : null,
    };
  });
}

async function readEncryptedDatabase(filePath) {
  let contents;
  try {
    contents = await fs.readFile(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, docs: [] };
    throw error;
  }

  await requireDatabaseEncryption();
  if (contents.length <= databaseHeader.length || !contents.subarray(0, databaseHeader.length).equals(databaseHeader)) {
    throw new Error('Die ausgewählte Datei ist keine gültige verschlüsselte Stift-Datenbank.');
  }
  const decrypted = await safeStorage.decryptStringAsync(contents.subarray(databaseHeader.length));
  let plaintext = decrypted.result;
  if (decrypted.shouldReEncrypt) {
    plaintext = (await safeStorage.decryptStringAsync(contents.subarray(databaseHeader.length))).result;
  }
  const docs = normalizeDatabaseDocs(JSON.parse(plaintext));
  if (decrypted.shouldReEncrypt) await writeEncryptedDatabase(filePath, JSON.stringify(docs));
  return { exists: true, docs };
}

async function writeEncryptedDatabase(filePath, serializedDocs) {
  await requireDatabaseEncryption();
  const encrypted = await safeStorage.encryptStringAsync(serializedDocs);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fs.writeFile(temporaryPath, Buffer.concat([databaseHeader, encrypted]), { mode: 0o600 });
    await fs.rename(temporaryPath, filePath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

function queueDatabaseSave(filePath, docs) {
  const serializedDocs = JSON.stringify(normalizeDatabaseDocs(docs));
  const write = databaseWriteQueue.catch(() => {}).then(() => writeEncryptedDatabase(filePath, serializedDocs));
  databaseWriteQueue = write;
  return write.then(() => ({ path: filePath }));
}

async function saveDatabasePath(filePath) {
  const temporaryPath = `${databaseSettingsPath}.${process.pid}.tmp`;
  await fs.mkdir(path.dirname(databaseSettingsPath), { recursive: true });
  await fs.writeFile(temporaryPath, JSON.stringify({ databasePath: filePath }), 'utf8');
  await fs.rename(temporaryPath, databaseSettingsPath);
}

async function loadDatabasePath() {
  try {
    const stored = JSON.parse(await fs.readFile(databaseSettingsPath, 'utf8'));
    if (typeof stored.databasePath === 'string' && path.isAbsolute(stored.databasePath)) return stored.databasePath;
  } catch { /* First launch or an unreadable preference: use the default path. */ }
  return path.join(app.getPath('userData'), 'stift-database.enc');
}

async function loadDarkMode() {
  try {
    const stored = JSON.parse(await fs.readFile(appearanceSettingsPath, 'utf8'));
    return stored.darkMode === true;
  } catch { return false; }
}

async function saveDarkMode(value) {
  darkMode = value === true;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(darkMode ? '#070c12' : '#f4f4f2');
  const temporaryPath = `${appearanceSettingsPath}.${process.pid}.tmp`;
  await fs.mkdir(path.dirname(appearanceSettingsPath), { recursive: true });
  await fs.writeFile(temporaryPath, JSON.stringify({ darkMode }));
  await fs.rename(temporaryPath, appearanceSettingsPath);
  return darkMode;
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
        { label: 'Neues Dokument', accelerator: 'CmdOrCtrl+N', click: () => sendMenuAction('new') },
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
  closeRequestPending = false;
  allowWindowClose = false;
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 680,
    minHeight: 520,
    title: 'Stift',
    backgroundColor: darkMode ? '#070c12' : '#f4f4f2',
    show: false,
    icon: path.join(__dirname, 'build', 'stift.png'),
    ...(process.platform === 'darwin' ? {
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 16, y: 19 },
    } : {}),
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('close', (event) => {
    if (allowWindowClose) return;
    event.preventDefault();
    if (closeRequestPending) return;
    closeRequestPending = true;
    mainWindow.webContents.send('stift:prepare-close');
  });
  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

ipcMain.handle('stift:set-dark-mode', async (_event, value) => saveDarkMode(value));

ipcMain.handle('stift:database-info', async () => {
  let encryptionAvailable = false;
  let encryptionBackend = 'nicht verfügbar';
  try {
    encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable();
    encryptionBackend = safeStorage.getSelectedStorageBackend?.() || 'System-Schlüsselbund';
    if (encryptionBackend === 'basic_text') encryptionAvailable = false;
  } catch { /* The settings view reports that encryption is unavailable. */ }
  let sizeBytes = 0;
  let lastSavedAt = null;
  try {
    const stats = await fs.stat(databasePath);
    sizeBytes = stats.size;
    lastSavedAt = stats.mtimeMs;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return { path: databasePath, encrypted: true, encryptionAvailable, encryptionBackend, sizeBytes, lastSavedAt };
});

ipcMain.handle('stift:database-load', async () => readEncryptedDatabase(databasePath));

ipcMain.handle('stift:database-save', async (_event, docs) => {
  return queueDatabaseSave(databasePath, docs);
});

ipcMain.handle('stift:startup-state', () => {
  const state = { resumeDocumentId };
  resumeDocumentId = null;
  return state;
});

ipcMain.handle('stift:finish-closing', async (event, request = {}) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('Ungültige Anfrage zum Schließen.');
  try {
    let docs = normalizeDatabaseDocs(request.docs);
    const activeId = typeof request.documentId === 'string' ? request.documentId : null;
    const removeEmptyCurrent = process.platform !== 'darwin' || isQuitting;
    const active = docs.find((doc) => doc.id === activeId);
    if (removeEmptyCurrent && active && !active.body.trim()) docs = docs.filter((doc) => doc.id !== activeId);
    await queueDatabaseSave(databasePath, docs);
    resumeDocumentId = process.platform === 'darwin' && !isQuitting && docs.some((doc) => doc.id === activeId)
      ? activeId
      : null;
    const window = mainWindow;
    closeRequestPending = false;
    allowWindowClose = true;
    window.close();
    return { closed: true };
  } catch (error) {
    closeRequestPending = false;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('stift:close-failed', error.message);
    throw error;
  }
});

ipcMain.handle('stift:database-choose-location', async () => {
  try {
    await requireDatabaseEncryption();
    await databaseWriteQueue.catch(() => {});
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Speicherort für die verschlüsselte Datenbank wählen',
      defaultPath: path.dirname(databasePath),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };

    const nextPath = path.join(result.filePaths[0], 'Stift-Datenbank.enc');
    if (path.resolve(nextPath) === path.resolve(databasePath)) return { canceled: false, path: databasePath };

    const existing = await readEncryptedDatabase(nextPath);
    if (existing.exists) {
      const decision = await dialog.showMessageBox(mainWindow, {
        type: 'question',
        message: 'An diesem Ort liegt bereits eine Stift-Datenbank.',
        detail: 'Soll diese Datenbank geöffnet werden? Die bisherige Datenbank bleibt an ihrem Speicherort erhalten.',
        buttons: ['Abbrechen', 'Vorhandene Datenbank öffnen'],
        defaultId: 1,
        cancelId: 0,
      });
      if (decision.response !== 1) return { canceled: true };
      await saveDatabasePath(nextPath);
      databasePath = nextPath;
      return { canceled: false, path: databasePath, switched: true, docs: existing.docs };
    }

    const current = await readEncryptedDatabase(databasePath);
    await writeEncryptedDatabase(nextPath, JSON.stringify(current.docs));
    await saveDatabasePath(nextPath);
    databasePath = nextPath;
    return { canceled: false, path: databasePath, switched: false };
  } catch (error) {
    return { canceled: true, error: error.message };
  }
});

ipcMain.handle('stift:show-error', async (_event, message) => {
  if (typeof message !== 'string') return;
  await dialog.showMessageBox(mainWindow, { type: 'error', title: 'Stift', message: message.slice(0, 1000) });
});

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

app.on('before-quit', (event) => {
  isQuitting = true;
  if (allowQuitAfterCleanup || process.platform !== 'darwin' || mainWindow || !resumeDocumentId || quitCleanupStarted) return;
  event.preventDefault();
  quitCleanupStarted = true;
  const lastDocumentId = resumeDocumentId;
  (async () => {
    try {
      const stored = await readEncryptedDatabase(databasePath);
      const lastDocument = stored.docs.find((doc) => doc.id === lastDocumentId);
      if (lastDocument && !lastDocument.body.trim()) {
        await queueDatabaseSave(databasePath, stored.docs.filter((doc) => doc.id !== lastDocumentId));
      }
    } catch (error) {
      console.error('Die letzte leere Notiz konnte beim Beenden nicht bereinigt werden:', error);
    }
    resumeDocumentId = null;
    allowQuitAfterCleanup = true;
    app.quit();
  })();
});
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
  const userDataPath = app.getPath('userData');
  knownFilesPath = path.join(userDataPath, 'known-markdown-files.json');
  databaseSettingsPath = path.join(userDataPath, 'settings.json');
  appearanceSettingsPath = path.join(userDataPath, 'appearance.json');
  databasePath = await loadDatabasePath();
  darkMode = await loadDarkMode();
  await loadKnownFiles();
  if (process.platform === 'darwin') app.dock.setIcon(nativeImage.createFromPath(path.join(__dirname, 'build', 'stift.png')));
  createMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
