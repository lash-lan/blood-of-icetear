const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('boiApp', { version: '0.1.0', quit: () => ipcRenderer.send('quit') });
