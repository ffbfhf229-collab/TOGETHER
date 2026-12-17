// Runs in the page before TOGETHER's own scripts, isolated from them
// (contextIsolation + sandbox). It only tells the web app that it's inside the
// desktop app; no Node.js or system access is handed to web content.
const { contextBridge, ipcRenderer } = require("electron");

// Only the packaged connection page receives configuration IPC.
if (location.protocol === 'file:' && location.pathname.endsWith('/connect.html')) {
  contextBridge.exposeInMainWorld('togetherConnection', Object.freeze({ connect: url => ipcRenderer.invoke('together:connect', url) }));
}

contextBridge.exposeInMainWorld("togetherDesktop", Object.freeze({
  isDesktop: true,
  platform: process.platform,
}));
