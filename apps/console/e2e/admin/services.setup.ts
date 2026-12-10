// The setup project of the admin console tests: it starts services.ts in a process of its own (the
// services must stay up after this worker ends) and waits for the state file. Only the project
// `admin` depends on it, so the other projects need no Docker.
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as setup } from '@playwright/test';
import { STATE_FILE, readState, stopServices } from './state';

const SERVICES_FILE = fileURLToPath(new URL('services.ts', import.meta.url));
const START_LIMIT_MS = 240_000;
const STEP_MS = 200;

setup('start the services of the admin console tests', async () => {
  setup.setTimeout(START_LIMIT_MS + 30_000);
  // The services of an earlier run that did not stop.
  await stopServices();
  await rm(STATE_FILE, { force: true });

  const dir = await mkdtemp(join(tmpdir(), 'prb-e2e-admin-'));
  const log = join(dir, 'services.log');
  const out = openSync(log, 'a');
  // NODE_OPTIONS of the worker can hold the loader of Playwright: Node.js runs services.ts itself.
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const child = spawn(process.execPath, [SERVICES_FILE, dir], {
    detached: true,
    stdio: ['ignore', out, out],
    env,
  });
  child.unref();
  const exit = { code: null as number | null };
  child.on('exit', (code) => {
    exit.code = code ?? -1;
  });

  const end = Date.now() + START_LIMIT_MS;
  while (readState()?.pid !== child.pid) {
    if (exit.code !== null || Date.now() > end) {
      if (exit.code === null) child.kill('SIGTERM');
      const text = await readFile(log, 'utf8').catch(() => '');
      await rm(dir, { recursive: true, force: true });
      throw new Error(`the services did not start:\n${text}`);
    }
    await new Promise((resolve) => setTimeout(resolve, STEP_MS));
  }
});
