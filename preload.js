'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('awatar', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  hover: (over) => ipcRenderer.send('hover', over),
  focus: () => ipcRenderer.send('focus'),
  chat: (id, messages) => ipcRenderer.invoke('chat', { id, messages }),
  setPlaylist: (url) => ipcRenderer.invoke('set-playlist', url),
  onSay: (cb) => ipcRenderer.on('say', (_e, d) => cb(d)),
  openMusic: () => ipcRenderer.send('open-music'),
  menuData: () => ipcRenderer.invoke('menu-dane'),
  menuAction: (a, arg) => ipcRenderer.invoke('menu-akcja', a, arg),
  showMenu: () => ipcRenderer.send('show-menu'),
  setMenuState: (state) => ipcRenderer.send('menu-state', state),
  onChunk: (cb) => ipcRenderer.on('chat-chunk', (_e, d) => cb(d)),
  onCursor: (cb) => ipcRenderer.on('cursor', (_e, d) => cb(d)),
  onCmd: (cb) => ipcRenderer.on('cmd', (_e, d) => cb(d)),
});
