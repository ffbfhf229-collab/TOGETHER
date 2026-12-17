const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('dashboardConnection',Object.freeze({retry:()=>ipcRenderer.invoke('dashboard:retry'),choose:()=>ipcRenderer.invoke('dashboard:choose'),remote:url=>ipcRenderer.invoke('dashboard:remote',url),help:()=>ipcRenderer.invoke('dashboard:help')}));
