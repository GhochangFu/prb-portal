// The web server of the console e2e tests (the webServer of playwright.config.ts; Node.js runs
// this file itself). It starts the proxy of 1 origin on ORIGIN_PORT and `next start` on NEXT_PORT
// with ADMIN_API_URL set to the forwarder of services.ts (planner decision D14). Each output line
// of next start goes to the console log file (consoleLogFile() of state.ts): "the console log" of
// the test-case file. SIGTERM and SIGINT stop both.
//
// With the argument --dev (the script dev:origin) it starts `next dev` on NEXT_PORT instead, and
// the proxy sends /admin/v1/ to the origin of ADMIN_API_URL of the environment. It writes no log
// file.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startOneOrigin } from './one-origin.ts';
import { API_PORT, FILES_ORIGIN, NEXT_PORT, ORIGIN_PORT, TAP_PORT } from './ports.ts';
import { consoleLogFile } from './state.ts';

const appDir = fileURLToPath(new URL('../../', import.meta.url));
const nextBin = createRequire(import.meta.url).resolve('next/dist/bin/next');
const dev = process.argv.includes('--dev');

function apiOrigin(): string {
  if (!dev) return `http://127.0.0.1:${String(API_PORT)}`;
  const value = process.env.ADMIN_API_URL;
  if (value === undefined || value === '') {
    throw new Error('dev:origin needs ADMIN_API_URL (the origin of the admin group)');
  }
  return new URL(value).origin;
}

async function main(): Promise<void> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // NODE_OPTIONS of the runner can hold a loader: next runs with Node.js only.
  delete env.NODE_OPTIONS;
  // The proxy of 1 origin is the 1 trusted proxy in front of the console (R1-46: next start runs
  // with NODE_ENV=production, where TRUST_PROXY_HOPS has no default).
  env.TRUST_PROXY_HOPS = '1';
  // The session-warning tests are written for a warning 120 s before the end (2 minutes); the
  // default of the setting is 300 s (owner answer Q1), which TC-R1-52-01 checks.
  env.CONSOLE_SESSION_WARNING_SECONDS ??= '120';
  if (dev) {
    const copy = spawnSync(
      process.execPath,
      ['../../packages/ui/scripts/copy-assets.mjs', 'public', '--console'],
      { cwd: appDir, stdio: 'inherit' },
    );
    if (copy.status !== 0) throw new Error('copy-assets failed');
  } else {
    env.ADMIN_API_URL = `http://127.0.0.1:${String(TAP_PORT)}`;
    // R1-25: the origin of the signed links of the file store (FILES_S3_PUBLIC_ENDPOINT of M).
    env.FILES_S3_PUBLIC_ENDPOINT = FILES_ORIGIN;
  }

  const proxy = await startOneOrigin(ORIGIN_PORT, {
    api: apiOrigin(),
    console: `http://127.0.0.1:${String(NEXT_PORT)}`,
  });
  // The host of the production image (HOSTNAME of apps/console/Dockerfile). With 127.0.0.1, Next.js
  // sends each rewrite of proxy.ts to itself in a new HTTP request (R1-138). `next dev` listens on
  // this computer only.
  const host = dev ? '127.0.0.1' : '0.0.0.0';
  const next = spawn(
    process.execPath,
    [nextBin, dev ? 'dev' : 'start', '--hostname', host, '--port', String(NEXT_PORT)],
    { cwd: appDir, env, stdio: ['ignore', dev ? 'inherit' : 'pipe', dev ? 'inherit' : 'pipe'] },
  );
  if (!dev) {
    const log = createWriteStream(consoleLogFile(), { flags: 'w' });
    next.stdout?.pipe(log);
    // The errors of next start show in the output of Playwright too.
    next.stderr?.on('data', (chunk: Buffer) => {
      log.write(chunk);
      process.stderr.write(chunk);
    });
  }

  let stopping = false;
  const stop = (code: number): void => {
    if (stopping) return;
    stopping = true;
    next.kill('SIGTERM');
    void proxy.close().finally(() => process.exit(code));
  };
  next.on('exit', (code) => {
    stop(code ?? 1);
  });
  process.on('SIGTERM', () => {
    stop(0);
  });
  process.on('SIGINT', () => {
    stop(0);
  });
}

main().catch((error: unknown) => {
  process.stderr.write(
    `console server: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});
