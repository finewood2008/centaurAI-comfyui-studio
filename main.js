const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

const APP_NAME = '本地图像实验室';
const APP_ICON = path.join(__dirname, 'assets', 'logo-512.png');
const APP_USER_DATA = path.join(app.getPath('appData'), 'centaur-image-studio');

app.setPath('userData', APP_USER_DATA);
app.setName(APP_NAME);

let mainWindow;
let comfyWindow = null;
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
    title: APP_NAME,
    icon: APP_ICON,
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
  if (!comfyWindow || comfyWindow.isDestroyed()) {
    comfyWindow = new BrowserWindow({
      width: 1200,
      height: 800,
      title: 'ComfyUI',
      icon: APP_ICON,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: false,
      },
    });
    comfyWindow.setMenuBarVisibility(false);
    comfyWindow.on('closed', () => { comfyWindow = null; });
  }
  comfyWindow.loadURL('http://127.0.0.1:8188').catch((error) => {
    console.error(`[comfyui] failed to open: ${error.message}`);
  });
  comfyWindow.show();
  comfyWindow.focus();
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
