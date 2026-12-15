// Local-only editor server for cards.json. It is never deployed: `npm run admin`
// starts it on 127.0.0.1, and it serves only the editor's own files, local
// images and one API route.
import http from 'node:http';
import { readFile, writeFile, rename, unlink, realpath, stat, chmod } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { validateManifest, ManifestError } from '../build/validate.js';

const PKG = fileURLToPath(new URL('..', import.meta.url));
export const MAX_BODY_BYTES = 1024 * 1024;
const EMPTY = '{\n  "version": 1,\n  "creatives": []\n}\n';

// The only repo files the browser may load.
const FILES = {
  '/': 'admin/index.html',
  '/admin/app.js': 'admin/app.js',
  '/admin/model.js': 'admin/model.js',
  '/admin/board.js': 'admin/board.js',
  '/admin/app.css': 'admin/app.css',
  '/src/render.js': 'src/render.js',
  '/src/select.js': 'src/select.js',
  '/build/validate.js': 'build/validate.js',
};

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const PAGE_CSP = [
  "default-src 'self'",
  "img-src 'self' https: data:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
// An image opened directly (for example a hostile SVG) gets no script and no origin.
const ASSET_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'content-security-policy': PAGE_CSP,
    ...extra,
  });
  res.end(body);
}

const fail = (res, status, ...errors) => send(res, status, JSON.stringify({ errors }));

// Resolves to the body text, or to null as soon as the body is over the
// limit. The caller then answers 413 and closes the connection.
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const onData = (c) => {
      size += c.length;
      if (size <= MAX_BODY_BYTES) return chunks.push(c);
      req.off('data', onData);
      req.pause();
      resolve(null);
    };
    req.on('data', onData);
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Answer 413 and drop the connection, so the rest of the upload is never read.
function tooLarge(req, res) {
  res.setHeader('connection', 'close');
  res.on('finish', () => req.destroy());
  return fail(res, 413, `body over ${MAX_BODY_BYTES} bytes`);
}

// Write to a temp file in the same folder, then rename: a crash never leaves
// a half-written file. A symlinked file is written at its target, so the link
// stays, and the new file keeps the old file's mode.
async function writeAtomic(file, text) {
  const target = await realpath(file).catch((e) => {
    if (e.code === 'ENOENT') return file;
    throw e;
  });
  const mode = await stat(target).then((st) => st.mode & 0o7777, () => null);
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    await writeFile(tmp, text);
    if (mode !== null) await chmod(tmp, mode);
    await rename(tmp, target);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
}

// Fingerprint of the file on disk; a missing file has its own fixed tag.
const etagOf = (text) => (text === null ? '"none"' : `"${createHash('sha256').update(text).digest('hex').slice(0, 32)}"`);

async function readManifestText(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

async function serveFile(res, file, extra) {
  let data;
  try {
    data = await readFile(file);
  } catch {
    return fail(res, 404, 'not found');
  }
  send(res, 200, data, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', extra);
}

// The real path of a file under assets/, or null. Symlinks are resolved first,
// so a link inside assets/ cannot point at a file outside it.
async function assetPath(root, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname.slice('/assets/'.length));
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  const inside = (base, file) => file.startsWith(base + path.sep);
  const base = path.resolve(root, 'assets');
  if (!inside(base, path.resolve(base, rel))) return null;
  try {
    const realBase = await realpath(base);
    const real = await realpath(path.resolve(base, rel));
    return inside(realBase, real) ? real : null;
  } catch {
    return null;
  }
}

export function createAdminServer({ root = process.cwd(), manifest = 'cards.json' } = {}) {
  const manifestFile = path.resolve(root, manifest);

  const server = http.createServer(async (req, res) => {
    try {
      const port = server.address().port;
      const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
      if (!hosts.includes(req.headers.host)) return fail(res, 403, 'unknown Host header');

      const { pathname } = new URL(req.url, `http://${req.headers.host}`);

      if (pathname === '/api/cards') {
        if (req.method === 'GET') {
          const text = await readManifestText(manifestFile);
          try {
            JSON.parse(text ?? EMPTY);
          } catch (e) {
            return fail(res, 500, `${manifest} is not valid JSON: ${e.message}`);
          }
          return send(res, 200, text ?? EMPTY, undefined, { etag: etagOf(text) });
        }
        if (req.method !== 'PUT') return fail(res, 405, 'method not allowed');
        if (!hosts.map((h) => `http://${h}`).includes(req.headers.origin)) {
          return fail(res, 403, 'save refused: request did not come from the editor');
        }
        if (!/^application\/json\b/.test(req.headers['content-type'] || '')) {
          return fail(res, 415, 'content type must be application/json');
        }
        if (!req.headers['if-match']) return fail(res, 428, 'save refused: missing If-Match header');
        if (Number(req.headers['content-length']) > MAX_BODY_BYTES) return tooLarge(req, res);
        const body = await readBody(req);
        if (body === null) return tooLarge(req, res);
        let data;
        try {
          data = JSON.parse(body);
        } catch (e) {
          return fail(res, 400, `body is not valid JSON: ${e.message}`);
        }
        try {
          validateManifest(data);
        } catch (e) {
          if (e instanceof ManifestError) return fail(res, 422, ...e.errors);
          throw e;
        }
        // Refuse to overwrite changes made on disk after the editor read the file.
        if (req.headers['if-match'] !== etagOf(await readManifestText(manifestFile))) {
          return fail(res, 409, `${manifest} changed on disk since the editor loaded it`);
        }
        const text = JSON.stringify(data, null, 2) + '\n';
        await writeAtomic(manifestFile, text);
        return send(res, 200, JSON.stringify({ ok: true, creatives: data.creatives.length }), undefined, {
          etag: etagOf(text),
        });
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method not allowed');
      if (FILES[pathname]) return serveFile(res, path.join(PKG, FILES[pathname]));
      if (pathname.startsWith('/assets/')) {
        const file = await assetPath(root, pathname);
        return file ? serveFile(res, file, { 'content-security-policy': ASSET_CSP }) : fail(res, 404, 'not found');
      }
      return fail(res, 404, 'not found');
    } catch (e) {
      return fail(res, 500, e.message);
    }
  });
  return server;
}

// Start the editor server on the loopback address only.
export function startAdminServer({ port = 4400, ...opts } = {}) {
  const server = createAdminServer(opts);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
