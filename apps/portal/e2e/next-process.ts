// A second Next.js server of an e2e test (R1-104), with its own port and settings. It keeps the
// output, and `stop` ends it also after a failed test.
import { type ChildProcess, spawn } from 'node:child_process';
import { get } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const appDir = fileURLToPath(new URL('../', import.meta.url));

export interface NextProcess {
  origin: string;
  /** The output until now. */
  log: () => string;
  /** The exit code, or null while the process runs. */
  exitCode: () => number | null;
  /** The status of /api/health, or 0 when no server answers. */
  health: () => Promise<number>;
  stop: () => Promise<void>;
}

export function startNext(
  command: 'start' | 'dev',
  port: number,
  settings: Readonly<Record<string, string>>,
): NextProcess {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: command === 'start' ? 'production' : 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    ...settings,
  };
  // NODE_OPTIONS can hold a loader: next runs with Node.js only.
  delete env.NODE_OPTIONS;
  const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
  const child: ChildProcess = spawn(
    process.execPath,
    [next, command, '--hostname', '127.0.0.1', '--port', String(port)],
    { cwd: appDir, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  child.stdout?.on('data', (part: Buffer) => (output += part.toString()));
  child.stderr?.on('data', (part: Buffer) => (output += part.toString()));
  const origin = `http://127.0.0.1:${String(port)}`;
  return {
    origin,
    log: () => output,
    exitCode: () => child.exitCode,
    health: () =>
      new Promise((resolve) => {
        get(`${origin}/api/health`, (answer) => {
          answer.resume();
          resolve(answer.statusCode ?? 0);
        }).on('error', () => {
          resolve(0);
        });
      }),
    stop: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const ended = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGTERM');
      await ended;
    },
  };
}
