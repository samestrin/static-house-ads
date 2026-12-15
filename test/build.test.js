import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { Window } from 'happy-dom';
import { build, BuildError } from '../build/build.js';
import { ManifestError } from '../build/validate.js';

let root;
const out = () => path.join(root, 'dist');
const manifest = (creatives) => JSON.stringify({ version: 1, creatives });
const HOUSE = { id: 'house-b', slots: ['sidebar'], url: 'https://site-b.dev/', title: 'Site B' };

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'shp-build-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const exists = (p) => access(p).then(() => true, () => false);

describe('build', () => {
  it('leaves the demo page out of a normal build', async () => {
    await writeFile(path.join(root, 'cards.json'), manifest([HOUSE]));
    await build({ root });
    expect((await readdir(out())).sort()).toEqual(['_headers', 'p.js']);
  });

  it('writes one p.js with the creatives inlined, plus the public files and the demo page with demo', async () => {
    await writeFile(path.join(root, 'cards.json'), manifest([HOUSE]));
    const result = await build({ root, demo: true });
    expect(result.creatives).toBe(1);
    const js = await readFile(path.join(out(), 'p.js'), 'utf8');
    expect(js).toContain('house-b');
    expect(js).not.toContain('__CREATIVES__');
    expect(result.gzip).toBe(gzipSync(js).length);
    expect(await exists(path.join(out(), '_headers'))).toBe(true);
    expect(await exists(path.join(out(), 'index.html'))).toBe(true);
  });

  it('never ships the local editor', async () => {
    await writeFile(path.join(root, 'cards.json'), manifest([HOUSE]));
    await build({ root });
    const all = await readdir(out(), { recursive: true });
    expect(all.filter((f) => /admin|server|model|app\.(js|css)/.test(f))).toEqual([]);
    expect(await readFile(path.join(out(), 'p.js'), 'utf8')).not.toMatch(/api\/cards/);
  });

  it('produces a script that fills a slot in a real page', async () => {
    await writeFile(path.join(root, 'cards.json'), manifest([HOUSE]));
    await build({ root });
    const js = await readFile(path.join(out(), 'p.js'), 'utf8');
    const window = new Window({ url: 'https://site-a.dev/post' });
    window.document.body.innerHTML = '<div data-promo-slot="sidebar"></div>';
    window.eval(js);
    const slot = window.document.querySelector('[data-promo-slot]');
    expect(slot.dataset.promoId).toBe('house-b');
    const href = new URL(slot.querySelector('a').href);
    expect(href.searchParams.get('utm_source')).toBe('site-a.dev');
    await window.happyDOM.close();
  });

  it('copies a referenced image under a content-hashed name and points the creative at it', async () => {
    await mkdir(path.join(root, 'assets', 'cards'), { recursive: true });
    await writeFile(path.join(root, 'assets', 'cards', 'b.webp'), 'IMAGE-BYTES');
    await writeFile(path.join(root, 'cards.json'), manifest([{ ...HOUSE, image: 'assets/cards/b.webp' }]));
    await build({ root });
    const files = await readdir(path.join(out(), 'assets', 'cards'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^b\.[0-9a-f]{10}\.webp$/);
    expect(await readFile(path.join(out(), 'assets', 'cards', files[0]), 'utf8')).toBe('IMAGE-BYTES');
    const js = await readFile(path.join(out(), 'p.js'), 'utf8');
    expect(js).toContain(`assets/cards/${files[0]}`);
  });

  it('treats any https image URL as remote, whatever its letter case', async () => {
    await writeFile(path.join(root, 'cards.json'), manifest([{ ...HOUSE, image: 'HTTPS://cdn.example/a.webp' }]));
    await build({ root });
    expect(await exists(path.join(out(), 'assets'))).toBe(false);
  });

  it('fails on a missing image and leaves the old output alone', async () => {
    await mkdir(out());
    await writeFile(path.join(out(), 'p.js'), 'OLD');
    await writeFile(path.join(root, 'cards.json'), manifest([{ ...HOUSE, image: 'assets/nope.webp' }]));
    await expect(build({ root })).rejects.toThrow(BuildError);
    await expect(build({ root })).rejects.toThrow(/image not found: assets\/nope\.webp/);
    expect(await readFile(path.join(out(), 'p.js'), 'utf8')).toBe('OLD');
  });

  it('fails on an invalid manifest and writes nothing', async () => {
    await writeFile(path.join(root, 'cards.json'), manifest([{ ...HOUSE, url: 'http://x' }]));
    await expect(build({ root })).rejects.toThrow(ManifestError);
    expect(await exists(out())).toBe(false);
  });

  it('names the file when the manifest is missing or not JSON', async () => {
    await expect(build({ root })).rejects.toThrow(/manifest not found: .*cards\.json/);
    await writeFile(path.join(root, 'cards.json'), '{ nope');
    await expect(build({ root })).rejects.toThrow(/cards\.json is not valid JSON/);
  });

  it('accepts another manifest path', async () => {
    await writeFile(path.join(root, 'other.json'), manifest([HOUSE]));
    expect((await build({ root, manifest: 'other.json' })).creatives).toBe(1);
  });

  it('fails when the gzipped script is over the size budget', async () => {
    await writeFile(path.join(root, 'cards.json'), manifest([HOUSE]));
    await expect(build({ root, maxGzip: 100 })).rejects.toThrow(/over the 100 byte budget/);
    expect(await exists(out())).toBe(false);
  });
});
