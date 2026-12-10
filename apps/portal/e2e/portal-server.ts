// The web server of the portal e2e tests: `node e2e/portal-server.ts <port>` starts `next start`
// and writes its standard output and standard error to PORTAL_LOG (the logs of the portal P, which
// the account tests read). It sends SIGTERM and SIGINT to the child and ends with its exit code.
// The file is in the temporary directory of the system, never in the repository. The name has a
// hash of this folder, so 2 checkouts do not use the same file.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { openSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

export const PORTAL_LOG = join(
  tmpdir(),
  `prb-e2e-portal-${createHash('sha256').update(here).digest('hex').slice(0, 16)}.log`,
);

function main(): void {
  const port = process.argv[2];
  if (port === undefined) throw new Error('usage: node portal-server.ts <port>');
  const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
  // The flag w: each run starts with an empty file.
  const out = openSync(PORTAL_LOG, 'w');
  const child = spawn(
    process.execPath,
    [next, 'start', '--hostname', '127.0.0.1', '--port', port],
    { stdio: ['ignore', out, out] },
  );
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      child.kill(signal);
    });
  }
  child.on('exit', (code, signal) => {
    process.exit(code ?? (signal === null ? 1 : 0));
  });
}

// Only when Node.js runs this file: the tests import PORTAL_LOG.
const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) main();
