#!/usr/bin/env node
// Usage: npm run admin [-- --manifest cards.json] [-- --port 4400] [-- --no-open]
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import { startAdminServer } from './server.js';

const { values } = parseArgs({
  options: {
    manifest: { type: 'string', default: 'cards.json' },
    port: { type: 'string', default: '4400' },
    'no-open': { type: 'boolean', default: false },
  },
});

const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('--port must be a whole number from 1 to 65535');
  process.exit(1);
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'darwin' ? ['open', [url]]
      : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
  child.on('error', () => {});
  child.unref();
}

try {
  const server = await startAdminServer({ root: process.cwd(), manifest: values.manifest, port });
  const url = `http://127.0.0.1:${server.address().port}/`;
  console.log(`Editing ${values.manifest} at ${url} (local only). Press Ctrl+C to stop.`);
  if (!values['no-open']) openBrowser(url);
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? `port ${port} is in use; pick another with --port` : e.message);
  process.exit(1);
}
