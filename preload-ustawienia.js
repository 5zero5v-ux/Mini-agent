'use strict';
// Okno „Klucze i linki”: adresy serwerów czatu, klucze API, link do playlisty.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ust', {
  dane: () => ipcRenderer.invoke('ust-dane'),
  zapisz: (d) => ipcRenderer.invoke('ust-zapisz', d),
  test: (d) => ipcRenderer.invoke('ust-test', d),
  link: (u) => ipcRenderer.invoke('ust-link', u),
});
