// Runs in the page before TOGETHER's own scripts, isolated from them
// (contextIsolation + sandbox). It only tells the web app that it's inside the
// desktop app; no Node.js or system access is handed to web content.
const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("togetherDesktop", Object.freeze({
  isDesktop: true,
  platform: process.platform,
}));
