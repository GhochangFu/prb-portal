// The state file of the services of the profile tests. The services process (services.ts) writes
// it when all services are ready; the test workers and the teardown read it. It is in the
// temporary directory of the system, never in the repository. The name has a hash of this folder,
// so 2 checkouts do not use the same file.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ServicesState {
  pid: number; // the services process
  dir: string; // its temporary directory (the message file and the log files)
  env: Record<string, string>; // the values PRB_E2E_*
}

const here = fileURLToPath(new URL('.', import.meta.url));

export const STATE_FILE = join(
  tmpdir(),
  `prb-e2e-profile-${createHash('sha256').update(here).digest('hex').slice(0, 16)}.json`,
);

export function readState(): ServicesState | undefined {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as ServicesState;
  } catch {
    return undefined;
  }
}

export const STOP_LIMIT_MS = 60_000;
const STEP_MS = 200;

// True while the process runs services.ts. On Linux the command line of the process must name
// services.ts, so a stale state file never stops another process that got the same ID.
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    return readFileSync(`/proc/${String(pid)}/cmdline`, 'utf8').includes('services.ts');
  } catch {
    return process.platform !== 'linux';
  }
}

/** Stops the services of the state file, if there are any. */
export async function stopServices(): Promise<void> {
  const state = readState();
  if (state === undefined) return;
  if (alive(state.pid)) {
    process.kill(state.pid, 'SIGTERM');
    const end = Date.now() + STOP_LIMIT_MS;
    while (alive(state.pid) && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, STEP_MS));
    }
    if (alive(state.pid)) process.kill(state.pid, 'SIGKILL');
  }
  await rm(state.dir, { recursive: true, force: true });
  await rm(STATE_FILE, { force: true });
}
