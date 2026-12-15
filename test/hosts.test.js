// Netlify and Cloudflare must serve the same build output with the same cache rules.
import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { OUT_DIR } from '../build/build.js';

const repo = path.resolve(import.meta.dirname, '..');
const read = (f) => readFile(path.join(repo, f), 'utf8');

describe('host configs', () => {
  it('Netlify builds with npm run build and publishes the build output', async () => {
    const toml = await read('netlify.toml');
    expect(toml).toMatch(/^\s*command\s*=\s*"npm run build"\s*$/m);
    expect(toml).toMatch(new RegExp(`^\\s*publish\\s*=\\s*"${OUT_DIR}"\\s*$`, 'm'));
  });

  it('Cloudflare serves the same build output as static assets', async () => {
    const cfg = JSON.parse(await read('wrangler.jsonc'));
    expect(path.normalize(cfg.assets.directory)).toBe(OUT_DIR);
    expect(cfg.main).toBeUndefined();
  });

  it('Cloudflare builds before every deploy, so it never uploads an old build', async () => {
    const cfg = JSON.parse(await read('wrangler.jsonc'));
    expect(cfg.build.command).toBe('npm run build');
  });

  it('one _headers file sets the cache rules for both hosts', async () => {
    const headers = await read('public/_headers');
    expect(headers).toMatch(
      /^\/p\.js\n\s+Cache-Control: public, max-age=300, stale-while-revalidate=86400$/m,
    );
    expect(headers).toMatch(/^\/assets\/\*\n\s+Cache-Control: public, max-age=31536000, immutable$/m);
  });
});
