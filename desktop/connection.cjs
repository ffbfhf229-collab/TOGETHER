const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');

function validateOrigin(value) {
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || u.pathname !== '/' ||
      net.isIP(u.hostname.replace(/[\[\]]/g, '')) || !u.hostname.includes('.') ||
      /\.(local|localhost|test|invalid|example)$/.test(u.hostname) || /(^|\.)example\.(com|org|net)$/.test(u.hostname)) {
    throw new Error('Enter the public HTTPS address of your TOGETHER server, without a path or sign-in details.');
  }
  return u.origin;
}
function readConnection(directory) {
  try { return validateOrigin(JSON.parse(fs.readFileSync(path.join(directory, 'connection.json'), 'utf8')).url); }
  catch { return null; }
}
module.exports = { validateOrigin, readConnection };
