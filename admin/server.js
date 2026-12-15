// Local-only editor server for cards.json. It is never deployed: `npm run admin`
// starts it on 127.0.0.1, and it serves only the editor's own files, local
// images and one API route.
import http from 'node:http';
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { validateManifest, ManifestError } from '../build/validate.js';

const PKG = fileURLToPath(new URL('..', import.meta.url));
export const MAX_BODY_BYTES = 1024 * 1024;
const EMPTY = '{\n  "version": 1,\n  "creatives": []\n}\n';

// The only repo files the browser may load.
const FILES = {
  '/': 'admin/index.html',
  '/admin/app.js': 'admin/app.js',
  '/admin/model.js': 'admin/model.js',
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

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let over = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) over = true;
      else chunks.push(c);
    });
    req.on('end', () => resolve(over ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Write to a temp file in the same folder, then rename: a crash never leaves a half-written file.
async function writeAtomic(file, text) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    await writeFile(tmp, text);
    await rename(tmp, file);
  } catch (e) {
    await unlink(tmp).catch(() => {});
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

function assetPath(root, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname.slice('/assets/'.length));
  } catch {
    return null;
  }
  const base = path.resolve(root, 'assets');
  const file = path.resolve(base, rel);
  return file.startsWith(base + path.sep) && !rel.includes('\0') ? file : null;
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
          let text;
          try {
            text = await readFile(manifestFile, 'utf8');
          } catch (e) {
            if (e.code !== 'ENOENT') throw e;
            text = EMPTY;
          }
          try {
            JSON.parse(text);
          } catch (e) {
            return fail(res, 500, `${manifest} is not valid JSON: ${e.message}`);
          }
          return send(res, 200, text);
        }
        if (req.method !== 'PUT') return fail(res, 405, 'method not allowed');
        if (!hosts.map((h) => `http://${h}`).includes(req.headers.origin)) {
          return fail(res, 403, 'save refused: request did not come from the editor');
        }
        if (!/^application\/json\b/.test(req.headers['content-type'] || '')) {
          return fail(res, 415, 'content type must be application/json');
        }
        const body = await readBody(req);
        if (body === null) return fail(res, 413, `body over ${MAX_BODY_BYTES} bytes`);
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
        await writeAtomic(manifestFile, JSON.stringify(data, null, 2) + '\n');
        return send(res, 200, JSON.stringify({ ok: true, creatives: data.creatives.length }));
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method not allowed');
      if (FILES[pathname]) return serveFile(res, path.join(PKG, FILES[pathname]));
      if (pathname.startsWith('/assets/')) {
        const file = assetPath(root, pathname);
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
