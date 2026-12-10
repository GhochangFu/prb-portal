// The lock of the shared services: the projects `profile` and `account` use 1 database and 1
// Redis, and world.reset() of 1 project must not run during a test of the other. Each test worker
// of the 2 projects holds the lock for its whole life (the worker fixture `connections`). The lock
// is a file in the temporary directory with the process ID of the holder; a file of a process
// that ended is removed. The name has a hash of this folder, so 2 checkouts do not share it.
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const LOCK_FILE = join(
  tmpdir(),
  `prb-e2e-world-${createHash('sha256').update(here).digest('hex').slice(0, 16)}.lock`,
);
export const LOCK_LIMIT_MS = 30 * 60_000;
const STEP_MS = 200;

function holderAlive(): boolean {
  let pid: number;
  try {
    pid = Number(readFileSync(LOCK_FILE, 'utf8'));
  } catch {
    return false;
  }
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Waits for the lock (at most LOCK_LIMIT_MS). Gives the function that frees it. */
export async function lockWorld(): Promise<() => void> {
  const end = Date.now() + LOCK_LIMIT_MS;
  for (;;) {
    try {
      const fd = openSync(LOCK_FILE, 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => {
        rmSync(LOCK_FILE, { force: true });
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    // An empty file can be a holder that did not write its ID yet: wait 1 step before a removal.
    if (!holderAlive()) {
      await new Promise((resolve) => setTimeout(resolve, STEP_MS));
      if (!holderAlive()) rmSync(LOCK_FILE, { force: true });
      continue;
    }
    if (Date.now() > end) throw new Error('the lock of the e2e world did not become free');
    await new Promise((resolve) => setTimeout(resolve, STEP_MS));
  }
}
