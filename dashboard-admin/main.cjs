const { app, BrowserWindow, Menu, dialog, ipcMain, session, utilityProcess, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const https = require('node:https');
const {Readable} = require('node:stream');
let window, worker, origin='', fingerprint='', certificate='', socketPath='', quitting=false;
app.setName('TOGETHER-ADMIN');
if(process.platform==='win32')app.setAppUserModelId('app.together.owner');
if (process.env.DASHBOARD_USER_DATA) app.setPath('userData',process.env.DASHBOARD_USER_DATA);
const localPage = path.join(__dirname,'status.html');
const configFile = () => path.join(app.getPath('userData'),'connection.json');
const runtimeFile = () => path.join(app.getPath('userData'),'runtime.json');
function runtime(state) { fs.mkdirSync(app.getPath('userData'),{recursive:true});fs.writeFileSync(runtimeFile(),JSON.stringify({pid:process.pid,...state})); }
function settings() {
  try { return JSON.parse(fs.readFileSync(configFile(),'utf8')); } catch {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname,'build/local-config.json'),'utf8')); } catch { return {}; }
  }
}
function validRemote(raw) {
  const url = new URL(raw);
  if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash || url.pathname!=='/' || ['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw new Error('Use the HTTPS origin of your hosted owner dashboard.');
  return url.origin;
}
function status(message) { runtime({state:'connection',message});if(window && !window.isDestroyed()) void window.loadFile(localPage,{query:{message}}); }
function stopWorker() { if(worker) {worker.postMessage('stop');const child=worker;setTimeout(()=>child.kill(),2500).unref();worker=null;} }
async function connect() {
  stopWorker();origin='';fingerprint='';certificate='';socketPath='';status('Starting your private workspace…');
  const cfg=settings();
  // Loopback traffic must never traverse a system/corporate proxy.
  await window.webContents.session.setProxy({mode:cfg.mode==='remote'?'system':'direct'});
  if(cfg.mode==='remote') {
    try {origin=validRemote(cfg.url);await window.loadURL(origin);} catch {status('Cannot reach the hosted dashboard. Check its HTTPS address and network connection in Connection settings.');} return;
  }
  if(!cfg.project || !fs.existsSync(path.join(cfg.project,'together-admin','.env.local'))) {status('Choose the existing TOGETHER 04_APP folder in Connection settings. Its private configuration stays on this computer.');return;}
  const serverRoot = app.isPackaged ? path.join(process.resourcesPath,'server','together-admin') : path.join(__dirname,'stage','server','together-admin');
  const env={...process.env,DASHBOARD_PROJECT:cfg.project,DASHBOARD_SERVER:serverRoot,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1'};
  delete env.NODE_OPTIONS;delete env.ELECTRON_RUN_AS_NODE;
  const diagnostics=process.env.DASHBOARD_DIAGNOSTICS==='1';
  worker=utilityProcess.fork(path.join(__dirname,'server.cjs'),[],{env,stdio:diagnostics?'pipe':'ignore',serviceName:'TOGETHER Admin server'});
  // Opt-in troubleshooting only: the server's error stack goes to a local file in this profile.
  if(diagnostics){const log=fs.createWriteStream(path.join(app.getPath('userData'),'server-diagnostics.log'),{flags:'a'});worker.stdout?.pipe(log);worker.stderr?.pipe(log);}
  const child=worker;
  child.on('message', async msg=>{
    if(worker!==child || quitting)return;
    if(msg.type==='ready') {origin=msg.origin;fingerprint=msg.fingerprint;certificate=msg.certificate;socketPath=msg.socketPath;try{await window.loadURL(origin);runtime({state:'ready',origin,fingerprint,certificate,socketPath});}catch(error){status(`The local dashboard could not be opened (${error.code || 'load failed'}). Retry or check Connection settings.`);}}
    else if(msg.type==='status'||msg.type==='error')status(msg.message);
  });
  child.on('exit',()=>{if(worker===child&&!quitting){worker=null;status('The dashboard server stopped. Retry to restart it. Your database and account data have been preserved.');}});
}
if(!app.requestSingleInstanceLock())app.quit();
else {
  app.on('second-instance',()=>{if(window){if(window.isMinimized())window.restore();window.focus();}});
  app.whenReady().then(()=>{
    const isolated=session.fromPartition(`dashboard-${randomUUID()}`);
    isolated.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
    isolated.setPermissionCheckHandler(()=>false);
    // The local HTTPS origin is served through a private Windows named pipe,
    // with TLS verified against the certificate delivered by our own child.
    // Hosted URLs retain Chromium's normal networking and certificate checks.
    isolated.protocol.handle('https',async request=>{
      if(!certificate || new URL(request.url).origin!==origin)return require('electron').net.fetch(request,{bypassCustomProtocolHandlers:true});
      const cookies=await isolated.cookies.get({url:request.url});
      return new Promise((resolve,reject)=>{
        const headers=Object.fromEntries(request.headers);
        // Protocol requests omit browser-generated Origin. Only our isolated
        // window, currently at the exact local origin, can supply that authority.
        // External navigation, frames and webviews are blocked separately.
        if(!headers.origin && window && new URL(window.webContents.getURL()).origin===origin)headers.origin=origin;
        // Custom protocols do not automatically run Chromium's network cookie
        // store. Use its isolated, in-memory jar, retaining HttpOnly/Secure flags.
        delete headers.cookie;
        if(cookies.length)headers.cookie=cookies.map(c=>`${c.name}=${c.value}`).join('; ');
        const url=new URL(request.url);
        const outgoing=https.request({hostname:url.hostname,socketPath,path:url.pathname+url.search,method:request.method,headers:{...headers,host:url.host},ca:certificate,agent:false},async response=>{
          try {
            for(const raw of response.headers['set-cookie']||[]){
              const parts=raw.split(';').map(p=>p.trim()),split=parts[0].indexOf('=');
              const name=parts[0].slice(0,split),value=parts[0].slice(split+1);
              // Only the existing owner-session cookie is server-set. The theme
              // preference is managed by document.cookie in the dashboard itself.
              if(name!=='__Host-tga_session')continue;
              const attributes=Object.fromEntries(parts.slice(1).map(p=>{const i=p.indexOf('=');return i<0?[p.toLowerCase(),true]:[p.slice(0,i).toLowerCase(),p.slice(i+1)];}));
              if(!value||Number(attributes['max-age'])===0){await isolated.cookies.remove(origin,name);continue;}
              if(!attributes.secure||!attributes.httponly||attributes.path!=='/'||attributes.domain)throw Error('Invalid owner session cookie');
              await isolated.cookies.set({url:origin,name,value,path:'/',secure:true,httpOnly:true,sameSite:'strict'});
            }
          const responseHeaders=new Headers();
          for(let i=0;i<response.rawHeaders.length;i+=2)responseHeaders.append(response.rawHeaders[i],response.rawHeaders[i+1]);
          resolve(new Response([204,205,304].includes(response.statusCode)||request.method==='HEAD'?null:Readable.toWeb(response),{status:response.statusCode,headers:responseHeaders}));
          }catch(error){response.destroy();reject(error);}
        });
        outgoing.on('error',reject);
        request.signal.addEventListener('abort',()=>outgoing.destroy(),{once:true});
        if(request.body)Readable.fromWeb(request.body).pipe(outgoing);else outgoing.end();
      });
    });
    window=new BrowserWindow({width:1440,height:960,minWidth:375,minHeight:600,title:'TOGETHER Admin',icon:path.join(__dirname,'build/icon.png'),backgroundColor:'#151517',show:false,webPreferences:{session:isolated,preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,devTools:!app.isPackaged}});
    window.once('ready-to-show',()=>window.show());
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    window.webContents.on('will-attach-webview',event=>event.preventDefault());
    window.webContents.on('will-navigate',(event,url)=>{try{if(new URL(url).origin===origin)return;}catch{}event.preventDefault();});
    window.webContents.on('did-fail-load',(_e,code,_description,url,isMainFrame)=>{if(code!==-3&&isMainFrame&&url.startsWith('https:'))status(`Dashboard connection lost (${code}). Retry, or check the backend and Connection settings.`);});
    window.webContents.on('render-process-gone',()=>status('The dashboard window stopped responding. Retry to reopen it.'));
    Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Dashboard',submenu:[{label:'Connection settings',click:()=>status('Choose the existing local project or connect to a hosted owner dashboard.')},{label:'Retry connection',click:connect},{type:'separator'},{role:'quit'}]},{label:'Edit',submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},{label:'View',submenu:[{role:'reload'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]}]));
    function trusted(event){return event.sender===window.webContents && event.senderFrame===window.webContents.mainFrame && event.senderFrame.url.split('?')[0]===require('node:url').pathToFileURL(localPage).href;}
    ipcMain.handle('dashboard:retry',event=>{if(trusted(event))return connect();});
    ipcMain.handle('dashboard:choose',async event=>{
      if(!trusted(event))return;
      const selected=await dialog.showOpenDialog(window,{title:'Choose the TOGETHER 04_APP folder',properties:['openDirectory']});
      if(selected.canceled)return;
      const project=selected.filePaths[0];
      if(!fs.existsSync(path.join(project,'together-admin','.env.local')))return {error:'That folder does not contain together-admin/.env.local.'};
      fs.mkdirSync(app.getPath('userData'),{recursive:true});fs.writeFileSync(configFile(),JSON.stringify({mode:'local',project}));await connect();
    });
    ipcMain.handle('dashboard:remote',async(event,url)=>{
      if(!trusted(event))return;
      try {const address=validRemote(url);fs.mkdirSync(app.getPath('userData'),{recursive:true});fs.writeFileSync(configFile(),JSON.stringify({mode:'remote',url:address}));await connect();} catch{return {error:'Enter a valid HTTPS origin, without credentials, path or query.'};}
    });
    ipcMain.handle('dashboard:help',event=>{if(trusted(event))return shell.openPath(path.join(app.isPackaged?process.resourcesPath:__dirname,'README.md'));});
    void connect();
  });
  app.on('window-all-closed',()=>app.quit());
  app.on('before-quit',()=>{quitting=true;stopWorker();fs.rmSync(runtimeFile(),{force:true});});
}
