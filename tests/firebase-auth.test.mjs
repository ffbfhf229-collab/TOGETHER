#!/usr/bin/env node
// Runs the real application and a fresh PostgreSQL database against Google's
// local Auth Emulator. This is regression evidence, never a production test.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import postgres from 'postgres';
import { startEmbeddedPostgres, migrate } from '../scripts/lib/database.mjs';
import { adminDatabaseUrl } from '../scripts/lib/env.mjs';

const run = crypto.randomBytes(4).toString('hex');
const dir = path.resolve('data/firebase-checks', run);
fs.mkdirSync(dir, {recursive:true});
const secret = () => crypto.randomBytes(32).toString('hex');
const env = { ...process.env, NODE_ENV:'development', AUTH_PROVIDER:'firebase',
  FIREBASE_PROJECT_ID:'demo-together', FIREBASE_API_KEY:'demo-only', FIREBASE_SERVICE_ACCOUNT_JSON:'',
  FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099', APP_URL:'http://127.0.0.1:3200',
  DATABASE_MODE:'embedded', DATABASE_ADMIN_URL:'', DB_PORT:'54340', DB_NAME:'together_firebase_check',
  DB_SUPERUSER_PASSWORD:secret(), DB_APP_PASSWORD:secret(), SESSION_SECRET:secret(),
  DOCUMENT_ENCRYPTION_KEY:secret(), DATA_DIR:dir, STORAGE_DRIVER:'local', MAIL_TRANSPORT:'outbox',
  SMTP_HOST:'', GMAIL_USER:'', GMAIL_APP_PASSWORD:'', CLIENT_IP_HEADER:'', TRUSTED_PROXY_HOPS:'1', NEXT_TELEMETRY_DISABLED:'1' };
env.DATABASE_URL=`postgres://together_app:${env.DB_APP_PASSWORD}@127.0.0.1:54340/${env.DB_NAME}`;
const base=env.APP_URL, emulator='http://127.0.0.1:9099';
let db, pg, server;
const log=fs.openSync(path.join(dir,'server.log'),'w');
let count=0;
async function step(name, fn) { await fn(); console.log(`PASS ${++count}: ${name}`); }
class Client {
  cookies=new Map();
  ip=`10.71.${crypto.randomInt(1,250)}.${crypto.randomInt(1,250)}`;
  async req(method,url,body) {
    const response=await fetch(base+url,{method,headers:{Origin:base,'X-Forwarded-For':this.ip,
      Cookie:[...this.cookies].map(([k,v])=>`${k}=${v}`).join('; '),'Content-Type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});
    for(const cookie of response.headers.getSetCookie()) { const [pair]=cookie.split(';');const [key,...v]=pair.split('=');if(v.join('='))this.cookies.set(key,v.join('='));else this.cookies.delete(key); }
    return {status:response.status,body:await response.json(),headers:response.headers};
  }
  get(url){return this.req('GET',url);}
  post(url,body={}){return this.req('POST',url,body);}
}
const password='OnlyTest8!'+run;
const input=(name,extra={})=>({nickname:name+run,email:`${name}.${run}@firebase.together.test`,password,
  birthDate:'1996-01-15',residenceCountry:'DE',acceptTerms:true,acceptPrivacy:true,...extra});
async function codes(email,type) {
  const res=await fetch(`${emulator}/emulator/v1/projects/demo-together/oobCodes`);
  assert.equal(res.status,200);return (await res.json()).oobCodes.filter(c=>c.email===email&&c.requestType===type);
}
async function verify(c,email) {
  const entries=await codes(email,'VERIFY_EMAIL');assert.ok(entries.length);
  const result=await c.post('/api/auth/verify-email',{token:entries.at(-1).oobCode});assert.equal(result.status,200,JSON.stringify(result.body));
}
try {
  assert.equal((await fetch(`${emulator}/emulator/v1/projects/demo-together/config`)).status,200,'Start the Firebase Auth Emulator on 127.0.0.1:9099 first.');
  pg=await startEmbeddedPostgres(env);
  assert.equal(pg.reused,false,'Refusing to reuse another test database.');
  await migrate(env);
  db=postgres(adminDatabaseUrl(env,env.DB_NAME),{max:1,onnotice:()=>{}});
  server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','-p','3200','-H','127.0.0.1'],{env,stdio:['ignore',log,log],windowsHide:true});
  let ready=false;
  for(let i=0;i<120;i++){try{if((await fetch(base+'/api/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
  assert.ok(ready,`Server failed to start; inspect ${dir}/server.log`);
  const adult=new Client(), adultData=input('adult');
  let id,uid;
  await step('registration creates linked Firebase and PostgreSQL account',async()=>{
    const r=await adult.post('/api/auth/signup',adultData);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.mailDelivered,true);id=r.body.userId;
    const [row]=await db`select firebase_uid,password_hash from public.users where id=${id}`;uid=row.firebase_uid;assert.ok(uid);assert.equal(row.password_hash,null);
    const [session]=await db`select firebase_session from public.sessions where user_id=${id}`;assert.ok(session.firebase_session);assert.ok(!session.firebase_session.includes(uid));
    const header=r.headers.get('set-cookie');assert.match(header,/HttpOnly/i);assert.match(header,/SameSite=lax/i);
  });
  await step('verification is required and updates after Firebase link',async()=>{
    assert.equal((await adult.get('/api/auth/me')).body.user.emailVerified,false);
    await verify(adult,adultData.email);assert.equal((await adult.get('/api/auth/me')).body.user.emailVerified,true);
  });
  await step('second device shares the account and wrong password fails',async()=>{
    const bad=await new Client().post('/api/auth/login',{email:adultData.email,password:'WrongPassword9'});assert.equal(bad.status,401);
    const device=new Client();assert.equal((await device.post('/api/auth/login',{email:adultData.email,password})).status,200);
    assert.equal((await device.get('/api/auth/me')).body.user.id,id);
  });
  await step('logout removes access on that device',async()=>{
    const c=new Client();await c.post('/api/auth/login',{email:adultData.email,password});assert.equal((await c.post('/api/auth/logout')).status,200);assert.equal((await c.get('/api/auth/me')).body.user,null);
  });
  await step('guardian link reveals nothing before matching verified adult signs in',async()=>{
    const child=new Client(), childData=input('child',{birthDate:`${new Date().getUTCFullYear()-13}-01-15`,guardianEmail:adultData.email,guardianConfirmed:true});
    assert.equal((await child.post('/api/auth/signup',childData)).status,200);
    assert.equal((await child.get('/api/account/guardian')).body.delivery,'share');
    const link=await child.post('/api/account/guardian',{guardianEmail:adultData.email});assert.equal(link.status,200,JSON.stringify(link.body));
    const token=new URL(link.body.guardianUrl).searchParams.get('token');
    assert.equal((await new Client().get('/api/auth/guardian-consent?token='+token)).status,401);
    assert.equal((await child.post('/api/auth/guardian-consent',{token,decision:'grant'})).status,403);
    const result=await adult.post('/api/auth/guardian-consent',{token,decision:'grant'});assert.equal(result.status,200,JSON.stringify(result.body));
    assert.equal((await child.get('/api/auth/me')).body.user.needsGuardian,false);
  });
  await step('password reset invalidates existing device sessions',async()=>{
    const r=await new Client().post('/api/auth/forgot-password',{email:adultData.email});assert.equal(r.status,200);
    const links=await codes(adultData.email,'PASSWORD_RESET');assert.ok(links.length);
    const reset=await new Client().post('/api/auth/reset-password',{token:links.at(-1).oobCode,password:password+'New9'});assert.equal(reset.status,200,JSON.stringify(reset.body));
    assert.equal((await adult.get('/api/auth/me')).body.user,null);
    assert.equal((await adult.post('/api/auth/login',{email:adultData.email,password:password+'New9'})).status,200);
  });
  await step('provider revocation rejects a signed-in device',async()=>{
    Object.assign(process.env,env);
    const {firebaseAuth}=await import('../src/server/firebase-provider.mjs');
    // Firebase timestamps have one-second resolution; make this revocation unambiguously later.
    await new Promise(r=>setTimeout(r,1100));await firebaseAuth().revokeRefreshTokens(uid);
    assert.equal((await adult.get('/api/auth/me')).body.user,null);
  });
  await step('account deletion removes local and Firebase identities',async()=>{
    assert.equal((await adult.post('/api/auth/login',{email:adultData.email,password:password+'New9'})).status,200);
    const removed=await adult.post('/api/account/delete',{password:password+'New9',confirm:'DELETE'});assert.equal(removed.status,200,JSON.stringify(removed.body));
    assert.equal((await db`select id from public.users where id=${id}`).length,0);
    assert.equal((await db`select uid from public.firebase_deletion_queue where uid=${uid}`).length,0);
    const {firebaseAuth}=await import('../src/server/firebase-provider.mjs');await assert.rejects(firebaseAuth().getUser(uid),{code:'auth/user-not-found'});
  });
  console.log(`Firebase integration: ${count} checks passed. Local emulator and isolated database only.`);
} finally {
  if(server){if(process.platform==='win32'){try{execFileSync('taskkill',['/pid',String(server.pid),'/t','/f'],{stdio:'ignore'});}catch{}}else server.kill('SIGTERM');}
  fs.closeSync(log);if(db)await db.end({timeout:2});if(pg)await pg.stop();
}
