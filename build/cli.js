#!/usr/bin/env node
// Usage: npm run build [-- --manifest cards.json] [-- --max-gzip 5120] [-- --demo]
import { parseArgs } from 'node:util';
import { build, BuildError, MAX_GZIP_BYTES } from './build.js';
import { ManifestError } from './validate.js';

const { values } = parseArgs({
  options: {
    manifest: { type: 'string', default: 'cards.json' },
    'max-gzip': { type: 'string', default: String(MAX_GZIP_BYTES) },
    demo: { type: 'boolean', default: false },
  },
});

const maxGzip = Number(values['max-gzip']);
if (!Number.isInteger(maxGzip) || maxGzip <= 0) {
  console.error('--max-gzip must be a whole number of bytes above 0');
  process.exit(1);
}

try {
  const r = await build({ root: process.cwd(), manifest: values.manifest, maxGzip, demo: values.demo });
  console.log(`built ${r.outDir}/p.js: ${r.creatives} creatives, ${r.bytes} bytes, ${r.gzip} gzipped`);
} catch (e) {
  if (e instanceof ManifestError || e instanceof BuildError) {
    console.error(e.message);
    process.exit(1);
  }
  throw e;
}
