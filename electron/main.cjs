const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverHandle = null;

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'نگین‌حساب — نرم‌افزار جامع فروشگاهی و حسابداری',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}`);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  const appRoot = app.getAppPath();
  const dataDir = path.join(app.getPath('userData'), 'data');

  process.env.NODE_ENV = 'production';
  process.env.NEGINHESAB_ELECTRON = '1';
  process.env.NEGINHESAB_ELECTRON_EMBEDDED = '1';
  process.env.NEGINHESAB_APP_DIR = appRoot;
  process.env.NEGINHESAB_DATA_DIR = dataDir;

  const serverEntry = path.join(appRoot, 'dist-server', 'server.mjs');
  const mod = await import(pathToFileURL(serverEntry).href);
  serverHandle = await mod.startServer(0);
  createWindow(serverHandle.port);
});

app.on('window-all-closed', () => {
  if (serverHandle && typeof serverHandle.close === 'function') {
    serverHandle.close();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
