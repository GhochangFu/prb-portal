// A built entry file (dist/main.js) of a service as a child process, for the tests that need the
// real start and stop of a service (R1-40). The output is kept; the process gets SIGKILL after
// the time limit, so that no process stays after a test.
import { spawn } from 'node:child_process';

export interface EntryProcess {
  readonly stdout: () => string;
  readonly stderr: () => string;
  // The exit code (null after a signal) and the time in ms from the start to the exit.
  readonly exited: Promise<{ code: number | null; ms: number }>;
  running(): boolean;
  signal(name: NodeJS.Signals): void;
  // SIGKILL when the process runs; then waits for the exit.
  kill(): Promise<void>;
}

export function startEntry(
  mainJs: string,
  env: Record<string, string | undefined>,
  limitMs = 120_000,
): EntryProcess {
  const started = Date.now();
  const child = spawn(process.execPath, [mainJs], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  let done = false;
  child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
  child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
  const timer = setTimeout(() => child.kill('SIGKILL'), limitMs);
  const exited = new Promise<{ code: number | null; ms: number }>((resolve) => {
    child.on('exit', (code) => {
      done = true;
      clearTimeout(timer);
      resolve({ code, ms: Date.now() - started });
    });
  });
  return {
    stdout: () => stdout,
    stderr: () => stderr,
    exited,
    running: () => !done,
    signal(name) {
      if (!done) child.kill(name);
    },
    async kill() {
      if (!done) child.kill('SIGKILL');
      await exited;
    },
  };
}

// Waits until fetch(url) gives the status (default 200), 60 s at most.
export async function waitForHttp(url: string, status = 200, limitMs = 60_000): Promise<void> {
  const end = Date.now() + limitMs;
  for (;;) {
    try {
      const res = await fetch(url);
      await res.arrayBuffer();
      if (res.status === status) return;
    } catch {
      // Not listening yet.
    }
    if (Date.now() > end) throw new Error(`no answer ${String(status)} after the time limit`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
