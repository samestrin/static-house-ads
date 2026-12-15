import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink, lstat, stat, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createAdminServer, startAdminServer, MAX_BODY_BYTES } from '../admin/server.js';

let root;
let server;
let port;

const VALID = { version: 1, creatives: [{ id: 'a', slots: ['sidebar'], url: 'https://a.example/', title: 'A' }] };

// node:http, not fetch, so tests can send any Host and Origin header.
function request(method, urlPath, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: urlPath,
        headers: Object.fromEntries(
          Object.entries({ host: `127.0.0.1:${port}`, ...headers }).filter(([, v]) => v !== undefined),
        ),
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

// Saves like the editor does: read the file's ETag first, then send it as If-Match.
const put = async (body, headers = {}) => {
  const etag = (await request('GET', '/api/cards')).headers.etag;
  return request('PUT', '/api/cards', {
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}`, 'if-match': etag, ...headers },
  });
};

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'shp-admin-'));
  server = createAdminServer({ root });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
afterEach(async () => {
  // Drop connections a test left open on purpose (an unfinished upload).
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await rm(root, { recursive: true, force: true });
});

describe('admin server: local only', () => {
  it('refuses a request with a foreign Host header (DNS rebinding)', async () => {
    const res = await request('GET', '/api/cards', { headers: { host: `evil.example:${port}` } });
    expect(res.status).toBe(403);
  });

  it('refuses a Host header on another port', async () => {
    const res = await request('GET', '/api/cards', { headers: { host: `127.0.0.1:${port + 1}` } });
    expect(res.status).toBe(403);
  });

  it('accepts localhost as well as 127.0.0.1', async () => {
    const res = await request('GET', '/api/cards', { headers: { host: `localhost:${port}` } });
    expect(res.status).toBe(200);
  });

  it('refuses a save from another origin', async () => {
    await writeFile(path.join(root, 'cards.json'), '{"version":1,"creatives":[]}');
    const res = await put(VALID, { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(await readFile(path.join(root, 'cards.json'), 'utf8')).toBe('{"version":1,"creatives":[]}');
  });

  it('refuses a save with no Origin header', async () => {
    const res = await request('PUT', '/api/cards', {
      body: JSON.stringify(VALID),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(403);
  });

  it('refuses a save that is not JSON by content type', async () => {
    const res = await put(VALID, { 'content-type': 'text/plain' });
    expect(res.status).toBe(415);
  });

  it('refuses a body over the size limit', async () => {
    const res = await put('x'.repeat(MAX_BODY_BYTES + 1));
    expect(res.status).toBe(413);
  });

  it('refuses at once a save whose Content-Length is over the limit, without reading the body', async () => {
    const etag = (await request('GET', '/api/cards')).headers.etag;
    const res = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          method: 'PUT',
          path: '/api/cards',
          headers: {
            host: `127.0.0.1:${port}`,
            origin: `http://127.0.0.1:${port}`,
            'content-type': 'application/json',
            'if-match': etag,
            'content-length': String(MAX_BODY_BYTES + 1),
          },
        },
        (r) => {
          r.resume();
          resolve(r.statusCode);
          req.destroy();
        },
      );
      req.on('error', () => {});
      // Send only a few bytes and never finish: the answer must not wait for the rest.
      req.write('{');
      setTimeout(() => reject(new Error('no answer before the body ended')), 2000);
    });
    expect(res).toBe(413);
  });

  it('stops reading a streamed body once it is over the limit, and writes nothing', async () => {
    const res = await put('x'.repeat(MAX_BODY_BYTES * 3)).catch((e) => ({ status: 'reset', e }));
    expect([413, 'reset']).toContain(res.status);
    expect(await readdir(root)).toEqual([]);
  });

  it('sends headers that stop framing and sniffing', async () => {
    const res = await request('GET', '/');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
  });
});

describe('admin server: cards API', () => {
  it('returns the manifest as written', async () => {
    const text = JSON.stringify(VALID, null, 2) + '\n';
    await writeFile(path.join(root, 'cards.json'), text);
    const res = await request('GET', '/api/cards');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(res.text)).toEqual(VALID);
  });

  it('returns an empty manifest when the file does not exist yet', async () => {
    const res = await request('GET', '/api/cards');
    expect(JSON.parse(res.text)).toEqual({ version: 1, creatives: [] });
  });

  it('reports a manifest file that is not valid JSON', async () => {
    await writeFile(path.join(root, 'cards.json'), '{ nope');
    const res = await request('GET', '/api/cards');
    expect(res.status).toBe(500);
    expect(JSON.parse(res.text).errors[0]).toMatch(/not valid JSON/);
  });

  it('saves a valid manifest, formatted, with a trailing newline', async () => {
    const res = await put(VALID);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text)).toEqual({ ok: true, creatives: 1 });
    expect(await readFile(path.join(root, 'cards.json'), 'utf8')).toBe(JSON.stringify(VALID, null, 2) + '\n');
  });

  it('writes exactly what was sent, without filling defaults', async () => {
    await put(VALID);
    const saved = JSON.parse(await readFile(path.join(root, 'cards.json'), 'utf8'));
    expect(saved.creatives[0]).not.toHaveProperty('tier');
    expect(saved.creatives[0]).not.toHaveProperty('weight');
  });

  it('refuses an invalid manifest with every error and writes nothing', async () => {
    await writeFile(path.join(root, 'cards.json'), '{"version":1,"creatives":[]}');
    const bad = { version: 1, creatives: [{ id: 'a', slots: ['sidebar'], url: 'http://a.example/', title: 'A', weight: 0 }] };
    const res = await put(bad);
    expect(res.status).toBe(422);
    const { errors } = JSON.parse(res.text);
    expect(errors).toHaveLength(2);
    expect(await readFile(path.join(root, 'cards.json'), 'utf8')).toBe('{"version":1,"creatives":[]}');
  });

  it('refuses a save when the file changed on disk after it was read', async () => {
    await writeFile(path.join(root, 'cards.json'), '{"version":1,"creatives":[]}');
    const etag = (await request('GET', '/api/cards')).headers.etag;
    await writeFile(path.join(root, 'cards.json'), '{"version":1,"creatives":[],"x":1}');
    const res = await put(VALID, { 'if-match': etag });
    expect(res.status).toBe(409);
    expect(JSON.parse(res.text).errors[0]).toMatch(/changed on disk/);
    expect(await readFile(path.join(root, 'cards.json'), 'utf8')).toBe('{"version":1,"creatives":[],"x":1}');
  });

  it('refuses a save with no If-Match header', async () => {
    const res = await put(VALID, { 'if-match': undefined });
    expect(res.status).toBe(428);
  });

  it('returns the new ETag after a save, so the next save works', async () => {
    const res = await put(VALID);
    const again = await request('PUT', '/api/cards', {
      body: JSON.stringify(VALID),
      headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}`, 'if-match': res.headers.etag },
    });
    expect(again.status).toBe(200);
  });

  it('accepts a first save when the file does not exist yet', async () => {
    expect((await put(VALID)).status).toBe(200);
  });

  it('refuses a body that is not valid JSON', async () => {
    const res = await put('{ nope');
    expect(res.status).toBe(400);
  });

  it('leaves no temp files behind after a save', async () => {
    await put(VALID);
    expect(await readdir(root)).toEqual(['cards.json']);
  });

  it('uses another manifest path when given one', async () => {
    await new Promise((r) => server.close(r));
    server = createAdminServer({ root, manifest: 'other.json' });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
    await put(VALID);
    expect(JSON.parse(await readFile(path.join(root, 'other.json'), 'utf8'))).toEqual(VALID);
  });

  it('refuses other methods on the API', async () => {
    expect((await request('DELETE', '/api/cards', { headers: { origin: `http://127.0.0.1:${port}` } })).status).toBe(405);
  });
});

describe('admin server: files', () => {
  it('serves the editor page', async () => {
    const res = await request('GET', '/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
  });

  it('serves the shared browser modules the editor imports', async () => {
    for (const p of ['/src/render.js', '/src/select.js', '/build/validate.js', '/admin/model.js', '/admin/app.js', '/admin/board.js']) {
      const res = await request('GET', p);
      expect(res.status, p).toBe(200);
      expect(res.headers['content-type'], p).toMatch(/text\/javascript/);
    }
  });

  it('does not serve other repo files', async () => {
    for (const p of ['/build/build.js', '/package.json', '/admin/server.js', '/cards.json', '/.git/config']) {
      expect((await request('GET', p)).status, p).toBe(404);
    }
  });

  it('serves local images from assets/', async () => {
    await mkdir(path.join(root, 'assets', 'cards'), { recursive: true });
    await writeFile(path.join(root, 'assets', 'cards', 'b.webp'), 'IMG');
    const res = await request('GET', '/assets/cards/b.webp');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    expect(res.text).toBe('IMG');
  });

  it('does not follow a symlink inside assets/ that points outside it', async () => {
    await writeFile(path.join(root, 'secret.txt'), 'SECRET');
    await mkdir(path.join(root, 'assets'), { recursive: true });
    await symlink(path.join(root, 'secret.txt'), path.join(root, 'assets', 'link.webp'));
    const res = await request('GET', '/assets/link.webp');
    expect(res.text).not.toContain('SECRET');
    expect(res.status).toBe(404);
  });

  it('still serves images when assets/ itself is a symlink to another folder', async () => {
    const real = await mkdtemp(path.join(tmpdir(), 'shp-assets-'));
    try {
      await writeFile(path.join(real, 'b.webp'), 'IMG');
      await symlink(real, path.join(root, 'assets'));
      const res = await request('GET', '/assets/b.webp');
      expect(res.status).toBe(200);
      expect(res.text).toBe('IMG');
    } finally {
      await rm(real, { recursive: true, force: true });
    }
  });

  it('never serves a file outside assets/', async () => {
    await writeFile(path.join(root, 'secret.txt'), 'SECRET');
    for (const p of ['/assets/../secret.txt', '/assets/%2e%2e/secret.txt', '/assets/..%2fsecret.txt', '/assets/%2e%2e%2fsecret.txt']) {
      const res = await request('GET', p);
      expect(res.text, p).not.toContain('SECRET');
      expect(res.status, p).toBe(404);
    }
  });

  it('serves images with a sandbox policy, so an SVG cannot run script on the editor origin', async () => {
    await mkdir(path.join(root, 'assets'), { recursive: true });
    await writeFile(path.join(root, 'assets', 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const res = await request('GET', '/assets/x.svg');
    expect(res.headers['content-security-policy']).toMatch(/sandbox/);
    expect(res.headers['content-security-policy']).toMatch(/default-src 'none'/);
  });

  it('returns 404 for a missing asset', async () => {
    expect((await request('GET', '/assets/nope.webp')).status).toBe(404);
  });
});

describe('startAdminServer', () => {
  it('listens on 127.0.0.1 only', async () => {
    const s = await startAdminServer({ root, port: 0 });
    try {
      expect(s.address().address).toBe('127.0.0.1');
    } finally {
      await new Promise((r) => s.close(r));
    }
  });
});

describe('admin server: save keeps the file it replaces', () => {
  it('writes through a symlinked cards.json and keeps the link', async () => {
    await mkdir(path.join(root, 'real'));
    await writeFile(path.join(root, 'real', 'cards.json'), JSON.stringify({ version: 1, creatives: [] }));
    await symlink(path.join('real', 'cards.json'), path.join(root, 'cards.json'));
    const res = await put(VALID);
    expect(res.status).toBe(200);
    expect((await lstat(path.join(root, 'cards.json'))).isSymbolicLink()).toBe(true);
    expect(JSON.parse(await readFile(path.join(root, 'real', 'cards.json'), 'utf8'))).toEqual(VALID);
    expect(await readdir(path.join(root, 'real'))).toEqual(['cards.json']);
  });

  it('keeps the file mode of cards.json', async () => {
    const file = path.join(root, 'cards.json');
    await writeFile(file, JSON.stringify({ version: 1, creatives: [] }));
    await chmod(file, 0o600);
    expect((await put(VALID)).status).toBe(200);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });
});
