'use strict';
// Okno „Połącz aplikacje”: katalog, własne strony i programy, kolejność, powiadomienia w tle.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('apl', {
  stan: () => ipcRenderer.invoke('apl-stan'),
  zKatalogu: (id) => ipcRenderer.invoke('apl-dodaj-z-katalogu', id),
  strona: (d) => ipcRenderer.invoke('apl-dodaj-strone', d),
  program: () => ipcRenderer.invoke('apl-dodaj-program'),
  usun: (id) => ipcRenderer.invoke('apl-usun', id),
  tlo: (id, on) => ipcRenderer.invoke('apl-tlo', id, on),
  otworz: (id) => ipcRenderer.invoke('apl-otworz', id),
  przesun: (id, dir) => ipcRenderer.invoke('apl-przesun', id, dir),
  nazwa: (id, n) => ipcRenderer.invoke('apl-zmien-nazwe', id, n),
  onStan: (cb) => ipcRenderer.on('apl-stan', (_e, s) => cb(s)),
});
