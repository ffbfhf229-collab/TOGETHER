// Server-side only. Store validated bytes as authenticated raw assets so the
// app's existing media authorization and encrypted-document format stay intact.
// Cloudinary credentials and signed delivery URLs never reach the frontend.
import { v2 as cloudinary } from 'cloudinary';
import crypto from 'node:crypto';

export function cloudinaryConfigFromEnv(env = process.env) {
  return { cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET };
}
export class CloudinaryStorage {
  constructor(config = cloudinaryConfigFromEnv()) {
    if (!/^[a-z0-9_-]+$/i.test(config.cloud_name || '') || !config.api_key || !config.api_secret) throw new Error('Cloudinary storage credentials are incomplete.');
    this.config = config;
  }
  id(key) {
    if (!/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/.test(key) || key.includes('..')) throw new Error('Invalid media key.');
    // Opaque, extensionless IDs avoid Cloudinary's extension restrictions for
    // encrypted .bin documents; bytes and original MIME stay in our database.
    return `together/${Buffer.from(key).toString('base64url')}`;
  }
  options() { return { ...this.config, resource_type: 'raw', type: 'authenticated', secure: true }; }
  url(key, signed = true) {
    return cloudinary.url(this.id(key), { ...this.options(), sign_url: signed });
  }
  async put(key, data) {
    try {
      await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({ ...this.options(), public_id: this.id(key), overwrite: false, timeout: 60_000 }, (error, result) => error ? reject(error) : resolve(result));
        stream.on('error', reject); stream.end(data);
      });
    } catch { throw new Error('Cloudinary upload failed. Check credentials, storage quota and the account file-size limit.'); }
  }
  async response(key, { method = 'GET', range } = {}) {
    let response;
    try {
      response = await fetch(this.url(key), { method, redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: range ? { Range: `bytes=${range.start}-${range.end}` } : {} });
    } catch { throw new Error('Cloudinary media service unavailable.'); }
    if (response.status === 404) return null;
    if (!response.ok || (range && response.status !== 206)) { await response.body?.cancel(); throw new Error('Cloudinary media read failed.'); }
    return response;
  }
  async get(key) { const response = await this.response(key); return response ? Buffer.from(await response.arrayBuffer()) : null; }
  async size(key) {
    const response = await this.response(key, { method: 'HEAD' });
    return response && response.headers.has('content-length') ? Number(response.headers.get('content-length')) : null;
  }
  async stream(key, range) { return (await this.response(key, { range }))?.body || null; }
  async delete(key) {
    try { await cloudinary.uploader.destroy(this.id(key), { ...this.options(), invalidate: true }); }
    catch { throw new Error('Cloudinary media deletion failed.'); }
  }
  async selfTest() {
    const key = `checks/${crypto.randomUUID()}.bin`;
    const bytes = crypto.randomBytes(48);
    await this.put(key, bytes);
    try {
      if (!(await this.get(key))?.equals(bytes) || await this.size(key) !== bytes.length) throw new Error('Cloudinary byte persistence check failed.');
      const partial = await this.stream(key, { start: 5, end: 15 });
      if (!partial || !Buffer.from(await new Response(partial).arrayBuffer()).equals(bytes.subarray(5, 16))) throw new Error('Cloudinary range check failed.');
      const anonymous = await fetch(this.url(key, false), { redirect: 'error', signal: AbortSignal.timeout(15_000) });
      await anonymous.body?.cancel();
      if (![401,403,404].includes(anonymous.status)) throw new Error('Cloudinary asset is not private.');
    } finally { await this.delete(key); }
  }
}
