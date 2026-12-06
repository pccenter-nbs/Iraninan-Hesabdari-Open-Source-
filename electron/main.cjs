const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');

let mainWindow = null;
let serverProc = null;

function createWindow() {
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

  mainWindow.loadURL('http://127.0.0.1:3000');
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  serverProc = spawn(process.execPath, ['--experimental-strip-types', path.join(__dirname, '..', 'server.ts')], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '3000',
    },
    cwd: userDataDir,
    stdio: 'ignore',
  });

  setTimeout(createWindow, 1200);
});

app.on('window-all-closed', () => {
  if (serverProc) serverProc.kill();
  if (process.platform !== 'darwin') app.quit();
});
