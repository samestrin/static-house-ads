// Build: validate the manifest, hash referenced images, bundle one p.js with
// the creatives inlined, then write dist/. Nothing is written unless every
// step passes, so a failed build never leaves a half-made dist/ behind.
import { readFile, writeFile, mkdir, rm, cp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import * as esbuild from 'esbuild';
import { validateManifest } from './validate.js';

const PKG = fileURLToPath(new URL('..', import.meta.url));
export const OUT_DIR = 'dist';
export const MAX_GZIP_BYTES = 5 * 1024;

export class BuildError extends Error {}

async function readManifest(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') throw new BuildError(`manifest not found: ${file}`);
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new BuildError(`${path.basename(file)} is not valid JSON: ${e.message}`);
  }
}

// Returns { [original path]: { name: hashed path, data } } for every local image.
async function hashAssets(root, creatives) {
  const assets = {};
  for (const c of creatives) {
    // The gate allows only https URLs or assets/ paths, so assets/ marks a local file.
    if (!c.image || !c.image.startsWith('assets/') || assets[c.image]) continue;
    let data;
    try {
      data = await readFile(path.join(root, c.image));
    } catch {
      throw new BuildError(`image not found: ${c.image} (creative "${c.id}")`);
    }
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 10);
    const ext = path.posix.extname(c.image);
    assets[c.image] = { name: `${c.image.slice(0, c.image.length - ext.length)}.${hash}${ext}`, data };
  }
  return assets;
}

export async function build({
  root = PKG,
  manifest = 'cards.json',
  outDir = path.join(root, OUT_DIR),
  maxGzip = MAX_GZIP_BYTES,
  demo = false,
} = {}) {
  const creatives = validateManifest(await readManifest(path.resolve(root, manifest)));
  const assets = await hashAssets(root, creatives);
  const shipped = creatives.map((c) => (assets[c.image] ? { ...c, image: assets[c.image].name } : c));

  const bundle = await esbuild.build({
    entryPoints: [path.join(PKG, 'src', 'entry.js')],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2019',
    legalComments: 'none',
    write: false,
    define: { __CREATIVES__: JSON.stringify(shipped) },
  });
  const js = bundle.outputFiles[0].contents;
  const gzip = gzipSync(js).length;
  if (gzip > maxGzip) {
    throw new BuildError(
      `p.js is ${gzip} bytes gzipped, over the ${maxGzip} byte budget. Remove creatives or raise --max-gzip.`,
    );
  }

  await rm(outDir, { recursive: true, force: true });
  // The demo page is for local checks and the demo site, not a live promo host.
  await cp(path.join(PKG, 'public'), outDir, {
    recursive: true,
    filter: (src) => demo || path.relative(path.join(PKG, 'public'), src) !== 'index.html',
  });
  await writeFile(path.join(outDir, 'p.js'), js);
  for (const { name, data } of Object.values(assets)) {
    await mkdir(path.dirname(path.join(outDir, name)), { recursive: true });
    await writeFile(path.join(outDir, name), data);
  }
  return { creatives: creatives.length, bytes: js.length, gzip, outDir };
}
