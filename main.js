const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

let mainWindow;
let backendProcess = null;

function startBackend() {
  backendProcess = spawn('python3', [
    path.join(__dirname, 'backend', 'server.py')
  ], {
    cwd: path.join(__dirname, 'backend'),
    stdio: ['ignore', 'pipe', 'pipe']
  });

  backendProcess.stdout.on('data', (data) => {
    console.log(`[backend] ${data}`);
  });
  backendProcess.stderr.on('data', (data) => {
    console.error(`[backend] ${data}`);
  });
  backendProcess.on('close', (code) => {
    console.log(`[backend] exited with code ${code}`);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 800,
    minHeight: 550,
    title: '半人马本地图片工作台',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'frontend', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

// IPC: open ComfyUI in a child window
ipcMain.on('open-comfyui', () => {
  const comfyWin = new BrowserWindow({
    width: 1200,
    height: 800,
    title: 'ComfyUI',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
    },
  });
  comfyWin.loadURL('http://127.0.0.1:8188');
  comfyWin.setMenuBarVisibility(false);
});

// IPC: launch OneTrainer as a desktop GUI process
let oneTrainerProc = null;
ipcMain.on('launch-onetrainer', () => {
  if (oneTrainerProc) {
    try { oneTrainerProc.kill(); } catch (e) {}
  }
  oneTrainerProc = spawn('bash', ['/home/user/项目/OneTrainer/start-ui.sh'], {
    cwd: '/home/user/项目/OneTrainer',
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, OT_PYTHON_CMD: 'python3' },
  });
  oneTrainerProc.unref();
});

ipcMain.on('stop-onetrainer', () => {
  if (oneTrainerProc) {
    try { oneTrainerProc.kill(); } catch (e) {}
    oneTrainerProc = null;
  }
  // also kill any external OneTrainer processes
  try {
    require('child_process').exec('pkill -f train_ui_qt');
  } catch (e) {}
});

app.whenReady().then(() => {
  startBackend();
  setTimeout(() => {
    createWindow();
  }, 2000);
});

app.on('window-all-closed', () => {
  if (backendProcess) backendProcess.kill();
  app.quit();
});

app.on('before-quit', () => {
  if (backendProcess) backendProcess.kill();
});
