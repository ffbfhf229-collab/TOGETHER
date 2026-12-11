/* eslint-disable @typescript-eslint/no-require-imports -- shared CommonJS module used by the Electron builder */
const net = require('node:net');

function validateAppUrl(value, { qa = false } = {}) {
  if (!value) throw new Error('TOGETHER_APP_URL is required. Public clients must open the shared production backend.');
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Use an origin URL without credentials, path, query or fragment.');
  if (qa && loopback && ['http:', 'https:'].includes(url.protocol)) return url.origin;
  if (url.protocol !== 'https:' || loopback || net.isIP(url.hostname.replace(/[\[\]]/g, '')) ||
      !url.hostname.includes('.') || /\.(local|localhost|test|invalid|example)$/.test(url.hostname) ||
      /(^|\.)example\.(com|org|net)$/.test(url.hostname)) throw new Error('Release builds require a public HTTPS hostname; local and placeholder addresses are refused.');
  return url.origin;
}

async function probeBackend(origin) {
  for (const [pathname, predicate] of [
    ['/api/health', body => body.ok === true],
    ['/api/manifest', body => body.name === 'TOGETHER' && body.display === 'standalone'],
  ]) {
    const response = await fetch(origin + pathname, { redirect: 'error', signal: AbortSignal.timeout(60000) });
    if (!response.ok || !predicate(await response.json())) throw new Error(`Production backend check failed at ${pathname}`);
  }
}
module.exports = { validateAppUrl, probeBackend };
