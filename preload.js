const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  openComfyUI: () => ipcRenderer.send('open-comfyui'),
  launchOneTrainer: () => ipcRenderer.send('launch-onetrainer'),
  stopOneTrainer: () => ipcRenderer.send('stop-onetrainer'),
});
