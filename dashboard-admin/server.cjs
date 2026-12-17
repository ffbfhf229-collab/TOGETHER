// Runs only in Electron's Node utility process, never in the browser renderer.
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const net = require('node:net');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const { X509Certificate, randomUUID } = require('node:crypto');
const selfsigned = require('selfsigned');
let server, nextApp, startupStage='reading local configuration';
const send = data => process.parentPort.postMessage(data);
function readEnv(file) {
  const parsed = require('node:util').parseEnv(fs.readFileSync(file, 'utf8'));
  for (const [k,v] of Object.entries(parsed)) if (process.env[k] === undefined || process.env[k] === '') process.env[k] = v.replaceAll('\\$', '$');
}
const listening = port => new Promise(resolve => {
  const socket = net.connect({host:'127.0.0.1',port});
  socket.once('connect',()=>{socket.destroy();resolve(true)});
  socket.once('error',()=>resolve(false));
  socket.setTimeout(800,()=>{socket.destroy();resolve(false)});
});
async function start() {
  const project = process.env.DASHBOARD_PROJECT;
  const nextRoot = process.env.DASHBOARD_SERVER;
  if (!project || !fs.existsSync(path.join(project,'together-admin','.env.local'))) throw new Error('Local configuration is missing. Select the existing 04_APP project folder in Connection settings.');
  readEnv(path.join(project,'together-admin','.env.local'));
  readEnv(path.join(project,'.env.local'));
  process.env.TOGETHER_ENV_FILE = path.join(project,'.env.local');
  process.env.NODE_ENV = 'production';
  // The shared database is an independent service. Only start an existing cluster;
  // never create/migrate/delete it and never stop it when this window closes.
  if (process.env.DATABASE_MODE !== 'external' && !process.env.ADMIN_DATABASE_URL && !await listening(Number(process.env.DB_PORT || 54329))) {
    const envLib = await import(pathToFileURL(path.join(project,'scripts/lib/env.mjs')).href);
    const cluster = path.join(envLib.dataDir(process.env),'postgres','PG_VERSION');
    if (!fs.existsSync(cluster)) throw new Error('The local PostgreSQL database has not been initialized. Complete the existing TOGETHER database setup first.');
    send({type:'status', message:'Starting the existing local database…'});
    const database = await import(pathToFileURL(path.join(project,'scripts/lib/database.mjs')).href);
    await database.startEmbeddedPostgres(process.env);
  }
  startupStage='connecting to the administration database';
  const fromServer = createRequire(path.join(nextRoot,'package.json'));
  const postgres = require('postgres');
  const url = process.env.ADMIN_DATABASE_URL || (process.env.DATABASE_MODE === 'external' ? process.env.DATABASE_ADMIN_URL : `postgres://postgres:${encodeURIComponent(process.env.DB_SUPERUSER_PASSWORD || '')}@127.0.0.1:${process.env.DB_PORT || 54329}/${process.env.DB_NAME || 'together'}`);
  if (!url) throw new Error('The administration database connection is not configured.');
  const sql = postgres(url,{max:1,connect_timeout:6,onnotice:()=>{}});
  try { await sql`select id from owner_admin.owner limit 1`; } catch { throw new Error('Cannot reach the configured administration database or its schema. Check the PostgreSQL service, network and existing migrations.'); } finally { await sql.end({timeout:2}); }
  const cert = await selfsigned.generate([{name:'commonName',value:'dashboard.together.local'}], {keySize:2048,algorithm:'sha256',notAfterDate:new Date(Date.now()+30*86400000),extensions:[{name:'subjectAltName',altNames:[{type:2,value:'dashboard.together.local'}]}]});
  startupStage='starting the private HTTPS server';
  let handler;
  server = https.createServer({key:cert.private,cert:cert.cert},(req,res)=>{
    if (!handler) { res.writeHead(503);res.end('Starting');return; }
    handler(req,res);
  });
  // Windows named pipe: encrypted local IPC, no public or loopback TCP listener.
  // Browser antivirus TLS interception cannot replace this private transport.
  const socketPath = `\\\\.\\pipe\\together-admin-${randomUUID()}`;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(socketPath,resolve)});
  const origin = 'https://dashboard.together.local';
  process.env.ADMIN_URL = origin;
  // Ignore any proxy headers supplied by a local browser. This server has no reverse proxy.
  process.env.CLIENT_IP_HEADER = '';
  process.env.TRUSTED_PROXY_HOPS = '1';
  const config = JSON.parse(fs.readFileSync(path.join(nextRoot,'.next','required-server-files.json'),'utf8')).config;
  // Same contract as Next's own standalone server.js: use the build-time config and
  // never look for a next.config file or webpack. A packaged Electron app can only
  // resolve modules inside its resources folder, and standalone output omits webpack.
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(config);
  process.chdir(nextRoot);
  startupStage='loading the production frontend';
  nextApp = fromServer('next')({dev:false,dir:nextRoot,conf:config,hostname:'dashboard.together.local',port:443});
  await nextApp.prepare();
  const nextHandler = nextApp.getRequestHandler();
  handler = (req,res) => {
    if (req.headers.host !== new URL(origin).host) { res.writeHead(400);res.end('Invalid host');return; }
    delete req.headers['x-forwarded-for'];delete req.headers['x-real-ip'];
    // Next's custom server derives redirect URLs from these headers. Set them
    // from our HTTPS listener, never from client-supplied forwarding headers.
    req.headers['x-forwarded-proto']='https';
    req.headers['x-forwarded-host']=new URL(origin).host;
    req.headers['x-forwarded-port']='443';
    nextHandler(req,res);
  };
  send({type:'ready',origin,socketPath,certificate:cert.cert,fingerprint:new X509Certificate(cert.cert).fingerprint256});
}
process.parentPort.on('message', async event => {
  if (event.data === 'stop') {
    server?.closeAllConnections();server?.close();
    try { await nextApp?.close(); } finally { process.exit(0); }
  }
});
start().catch(error=>{send({type:'error',message:`The dashboard could not start while ${startupStage}. Check Connection settings and PostgreSQL availability. ${error.code && /^[A-Z_]+$/.test(error.code) ? error.code : ''}`});if(process.env.DASHBOARD_DIAGNOSTICS==='1')console.error(error.stack);server?.closeAllConnections();server?.close();process.exitCode=1;});
