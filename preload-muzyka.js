'use strict';
// Okno „Muzyka”: wybór źródła muzyki (serwis, zapisany link, folder z plikami).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('muzyka', {
  stan: () => ipcRenderer.invoke('muzyka-stan'),
  graj: (url) => ipcRenderer.invoke('muzyka-graj', url),
  stop: () => ipcRenderer.invoke('muzyka-stop'),
  folder: (on) => ipcRenderer.invoke('muzyka-folder', on),
  otworzFolder: () => ipcRenderer.invoke('muzyka-folder-otworz'),
  odtwarzacz: () => ipcRenderer.invoke('muzyka-odtwarzacz'),
  usun: (url) => ipcRenderer.invoke('muzyka-usun', url),
  onStan: (cb) => ipcRenderer.on('muzyka-stan', (_e, s) => cb(s)),
});
