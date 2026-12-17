// Production frontend + real Electron window and packaged executable, isolated DB only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { _electron, expect } from '@playwright/test';
import { setupDatabase, dropDatabase, seed, testKeys, STRONG_PASSWORD } from '../../together-admin/tests/harness.mjs';
import { hashPassword, encryptSecret, newTotpSecret, totpCode, totpStep } from '../../together-admin/src/server/crypto.ts';

const root=path.resolve('dashboard-admin'), output=path.resolve('test-results/admin-desktop');
fs.mkdirSync(output,{recursive:true});
const {db,sql,url}=await setupDatabase();
let application, packaged;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const portOpen=socketPath=>new Promise(resolve=>{const s=net.connect(socketPath);s.once('connect',()=>{s.destroy();resolve(true)});s.once('error',()=>resolve(false));});
async function closed(origin){for(let i=0;i<30;i++){if(!await portOpen(origin))return;await wait(200);}throw Error('Owned server survived shutdown');}
function safeEnv(userData){const env={};for(const [k,v]of Object.entries(process.env))if(/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMFILES.*|COMMONPROGRAMFILES.*|HOMEDRIVE|HOMEPATH|USERNAME|COMPUTERNAME|PROCESSOR_.*|NUMBER_OF_PROCESSORS|DASHBOARD_DIAGNOSTICS)$/i.test(k))env[k]=v;return {...env,DASHBOARD_USER_DATA:userData};}
async function runtime(userData){for(let i=0;i<120;i++){try{const state=JSON.parse(fs.readFileSync(path.join(userData,'runtime.json')));if(state.state==='ready')return state;if(/could not|stopped|missing/i.test(state.message||'')){let log='';try{log=fs.readFileSync(path.join(userData,'server-diagnostics.log'),'utf8').slice(-4000);}catch{}throw Error(state.message+(log?`\n--- server diagnostics (DASHBOARD_DIAGNOSTICS=1) ---\n${log}`:''));}}catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e;}await wait(500);}throw Error('Startup timeout');}
async function request(page,route,body){return page.evaluate(async({route,body})=>{const r=await fetch(route,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:r.status,data:await r.json()};},{route,body});}
let passed=0;
const pass=message=>{console.log(`PASS ${++passed}: ${message}`);};
try{
  await seed(sql);
  const keys=testKeys(), secret=newTotpSecret();
  const project=path.join(output,'project');fs.mkdirSync(path.join(project,'together-admin'),{recursive:true});
  fs.writeFileSync(path.join(project,'.env.local'),'DATABASE_MODE=external\n');
  fs.writeFileSync(path.join(project,'together-admin/.env.local'),Object.entries({ADMIN_DATABASE_URL:url,ADMIN_SESSION_SECRET:keys.session,ADMIN_ENCRYPTION_KEY:keys.encryption,ADMIN_ENFORCE_PRODUCTION_RULES:'false',ADMIN_RATE_LIMIT_PER_MINUTE:'5000'}).map(([k,v])=>`${k}=${v}`).join('\n'));
  const weak=await hashPassword('666666');await sql`insert into owner_admin.owner (id,password_hash) values(1,${weak})`;
  // Fresh profiles: a runtime.json left by an earlier failed run must never be read as this run's state.
  const userData=path.join(output,'development-profile');fs.rmSync(userData,{recursive:true,force:true});fs.mkdirSync(userData,{recursive:true});fs.writeFileSync(path.join(userData,'connection.json'),JSON.stringify({mode:'local',project}));
  application=await _electron.launch({executablePath:path.join(root,'node_modules/electron/dist/electron.exe'),args:[root],env:safeEnv(userData),timeout:90000});
  const page=await application.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('console',m=>{if(m.type()==='error')console.log('Browser:',m.text())});
  page.on('pageerror',e=>console.log('Page error:',e.message));
  const ready=await runtime(userData);
  await expect(page.getByTestId('login-card')).toBeVisible({timeout:90000});
  assert.match(page.url(),/^https:\/\/dashboard\.together\.local/);pass('production frontend starts automatically over certificate-verified TLS on a private Windows pipe');
  const prefs=await application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
  assert.equal(prefs.sandbox,true);assert.equal(prefs.contextIsolation,true);assert.equal(prefs.nodeIntegration,false);assert.equal(await page.evaluate(()=>typeof window.require),'undefined');pass('renderer sandbox and isolation enforced');
  assert.equal((await request(page,'/api/users')).status,401);pass('direct administrative API access is unauthorized');
  let r=await request(page,'/api/auth/login',{password:'666666'});assert.equal(r.status,403);assert.equal(r.data.error.code,'weak_password');pass('production rejects weak password despite development override');
  await sql`update owner_admin.owner set password_hash=${await hashPassword(STRONG_PASSWORD)},password_changed_at=now() where id=1`;
  r=await request(page,'/api/auth/login',{password:STRONG_PASSWORD});assert.equal(r.status,403);assert.equal(r.data.error.code,'mfa_setup_required');pass('production requires MFA');
  await sql`update owner_admin.owner set totp_secret=${encryptSecret(secret,Buffer.from(keys.encryption,'hex'))},totp_enabled_at=now() where id=1`;
  await page.locator('#password').fill(STRONG_PASSWORD);await page.getByTestId('login-submit').click();
  await expect(page.locator('input[autocomplete="one-time-code"]')).toBeVisible();
  assert.equal((await request(page,'/api/users')).status,401);
  await page.locator('input[autocomplete="one-time-code"]').fill(totpCode(secret,totpStep()));
  // The form automatically submits a complete six-digit authenticator code.
  await expect(page.getByTestId('overview')).toBeVisible({timeout:45000});
  await expect(page.getByTestId('stat-users')).toContainText('3');pass('password + TOTP opens real database overview');
  const cookie=await application.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.session.cookies.get({name:'__Host-tga_session'})).map(({secure,httpOnly,sameSite})=>({secure,httpOnly,sameSite}))[0]);assert.ok(cookie?.secure&&cookie?.httpOnly&&cookie.sameSite==='strict');assert.equal(await page.evaluate(()=>document.cookie.includes('__Host-tga_session')),false);pass('production session cookie is Secure, HttpOnly and SameSite Strict');
  r=await request(page,'/api/announcements',{});assert.equal(r.status,403);assert.equal(r.data.error.code,'csrf');pass('authenticated writes still require CSRF');
  await page.screenshot({path:path.join(output,'desktop-overview.png')});
  await application.close();application=null;await closed(ready.socketPath);assert.equal(fs.existsSync(path.join(userData,'runtime.json')),false);pass('closing the window shuts down its server and clears runtime state');
  assert.equal((await sql`select count(*)::int as n from public.users`)[0].n,3);pass('shutdown preserves the database');

  const packagedData=path.join(output,'packaged-profile');fs.rmSync(packagedData,{recursive:true,force:true});fs.mkdirSync(packagedData,{recursive:true});fs.writeFileSync(path.join(packagedData,'connection.json'),JSON.stringify({mode:'local',project}));
  // Started like a Start-menu shortcut, with a visible window: a hidden first window has no
  // main-window handle, so the normal close below (CloseMainWindow) would have nothing to close.
  packaged=spawn(process.env.TOGETHER_ADMIN_PACKAGED_EXE || path.join(root,'dist/win-unpacked/TOGETHER-ADMIN.exe'),[],{env:safeEnv(packagedData),stdio:'ignore',windowsHide:false});
  const installed=await runtime(packagedData);
  const result=await new Promise((resolve,reject)=>{
    https.get({hostname:new URL(installed.origin).hostname,socketPath:installed.socketPath,path:'/login',ca:installed.certificate},res=>{assert.equal(res.socket.getPeerCertificate().fingerprint256,installed.fingerprint);let html='';res.on('data',d=>html+=d);res.on('end',()=>resolve({status:res.statusCode,html}));}).on('error',reject);
  });assert.equal(result.status,200);assert.match(result.html,/login-card/);pass('final packaged dashboard.exe starts a working production login');
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`(Get-Process -Id ${packaged.pid}).CloseMainWindow() | Out-Null`],{windowsHide:true});
  for(let i=0;i<40&&packaged.exitCode===null;i++)await wait(250);
  assert.notEqual(packaged.exitCode,null);await closed(installed.socketPath);packaged=null;pass('packaged window closes normally with no orphan server');

  const missingData=path.join(output,'missing-profile');fs.mkdirSync(missingData,{recursive:true});fs.writeFileSync(path.join(missingData,'connection.json'),JSON.stringify({mode:'local',project:path.join(output,'missing')}));
  application=await _electron.launch({executablePath:path.join(root,'node_modules/electron/dist/electron.exe'),args:[root],env:safeEnv(missingData)});
  const errorPage=await application.firstWindow();await expect(errorPage.locator('#status')).toContainText('Choose the existing TOGETHER');await expect(errorPage.locator('#choose')).toBeVisible();
  await errorPage.getByText('Connect to a hosted dashboard').click();await errorPage.locator('#url').fill('http://insecure.example.test');await errorPage.locator('#remote').click();await expect(errorPage.locator('#error')).toContainText('valid HTTPS');pass('missing configuration has recovery UI; insecure remote URLs are rejected');
  console.log(`${passed} desktop checks passed.`);
}finally{
  await application?.close().catch(()=>{});
  if(packaged?.exitCode===null)execFileSync('taskkill',['/pid',String(packaged.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});
  await sql.end({timeout:3});await dropDatabase();if(db&&!db.reused)await db.stop();
}
