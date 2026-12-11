import http from 'node:http';
http.createServer((request, response) => {
  console.log('QA fixture request:', request.method, request.url);
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end('<!doctype html><meta name="viewport" content="width=device-width"><title>TOGETHER</title><h1>TOGETHER QA backend reached</h1>');
}).listen(3198, '127.0.0.1');
