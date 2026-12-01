const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petApi', {
  loadState: () => ipcRenderer.invoke('load-state'),
  getScreen: () => ipcRenderer.invoke('get-screen'),
  saveState: (state) => ipcRenderer.send('save-state', state),
  setClickThrough: (ignore) => ipcRenderer.send('set-click-through', ignore),
  onCommand: (fn) => ipcRenderer.on('pet-command', (_e, cmd) => fn(cmd)),
  onLedges: (fn) => ipcRenderer.on('ledges', (_e, ledges) => fn(ledges)),
});
