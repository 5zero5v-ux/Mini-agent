'use strict';
// Kreator konfiguracji: czat AI (klucze API), połączone aplikacje (logowania), muzyka.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ust', {
  dane: () => ipcRenderer.invoke('ust-dane'),
  zapisz: (d) => ipcRenderer.invoke('ust-zapisz', d),
  test: (d) => ipcRenderer.invoke('ust-test', d),
  link: (u) => ipcRenderer.invoke('ust-link', u),
});
contextBridge.exposeInMainWorld('apl', {
  stan: () => ipcRenderer.invoke('apl-stan'),
  zKatalogu: (id) => ipcRenderer.invoke('apl-dodaj-z-katalogu', id),
  program: () => ipcRenderer.invoke('apl-dodaj-program'),
  usun: (id) => ipcRenderer.invoke('apl-usun', id),
  tlo: (id, on) => ipcRenderer.invoke('apl-tlo', id, on),
  otworz: (id) => ipcRenderer.invoke('apl-otworz', id),
  onStan: (cb) => ipcRenderer.on('apl-stan', (_e, s) => cb(s)),
});
contextBridge.exposeInMainWorld('kreator', {
  koniec: () => ipcRenderer.invoke('kreator-koniec'),
});
