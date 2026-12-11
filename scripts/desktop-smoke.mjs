import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';

const server = http.createServer((request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end('<!doctype html><title>TOGETHER startup check</title><h1>TOGETHER</h1>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const env = { ...process.env, UI_BASE_URL: `http://127.0.0.1:${server.address().port}` };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--project=app'], { env, stdio: 'inherit' });
const code = await new Promise(resolve => child.on('exit', resolve));
server.close();
if (code !== 0) process.exit(1);
const file = path.resolve('desktop/dist/build-info.json');
const info = JSON.parse(fs.readFileSync(file, 'utf8'));
info.startupTested = true;
info.startupTestedAt = new Date().toISOString();
fs.writeFileSync(file, JSON.stringify(info, null, 2));
