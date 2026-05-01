/**
 * Echo of Her — Preload Script
 * 安全桥接渲染进程与主进程通信
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('echoAPI', {
  // 窗口控制
  minimize: () => ipcRenderer.invoke('window-minimize'),
  close: () => ipcRenderer.invoke('window-close'),
  togglePin: () => ipcRenderer.invoke('window-toggle-pin'),
  setOpacity: (level) => ipcRenderer.invoke('window-toggle-opacity', level),
  getPort: () => ipcRenderer.invoke('get-server-port'),
});
