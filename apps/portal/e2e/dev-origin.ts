// The script dev:origin of the portal (local development only; Node.js runs this file itself). The
// pages of the browser call /candidate/v1/ on their own origin, as behind the CDN or the ingress of
// design §16.1. This script gives 1 origin to the browser: it starts the proxy of the e2e tests
// (profile/proxy.ts) on DEV_ORIGIN_PORT and `next dev` on DEV_NEXT_PORT. The proxy sends each path
// that starts with /candidate/v1/otp/ to OTP_URL (the OTP service), each other path that starts
// with /candidate/v1/ to CANDIDATE_API_URL (the candidate group of the API), and each other path to
// `next dev` (also the web socket of `next dev`). The 2 origins come from the environment or from
// apps/portal/.env.local.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startProxy } from './profile/proxy.ts';

// PORTAL_ORIGIN of .env.example (the candidate group and the OTP service check it).
const DEV_ORIGIN_PORT = 3101;
// Not a port of the e2e tests of apps/portal (3100 to 3105, 3111) or apps/console (3102, 3106 to
// 3109).
const DEV_NEXT_PORT = 3110;

const appDir = fileURLToPath(new URL('../', import.meta.url));
const nextBin = createRequire(import.meta.url).resolve('next/dist/bin/next');

function originOf(name: 'CANDIDATE_API_URL' | 'OTP_URL'): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`dev:origin needs ${name} (in the environment or apps/portal/.env.local)`);
  }
  return new URL(value).origin;
}

async function main(): Promise<void> {
  const upstreams = {
    api: originOf('CANDIDATE_API_URL'),
    otp: originOf('OTP_URL'),
    portal: `http://127.0.0.1:${String(DEV_NEXT_PORT)}`,
  };
  const copy = spawnSync(
    process.execPath,
    ['../../packages/ui/scripts/copy-assets.mjs', 'public'],
    {
      cwd: appDir,
      stdio: 'inherit',
    },
  );
  if (copy.status !== 0) throw new Error('copy-assets failed');

  const proxy = await startProxy(DEV_ORIGIN_PORT, upstreams);
  const env: NodeJS.ProcessEnv = { ...process.env };
  // NODE_OPTIONS can hold a loader: next runs with Node.js only.
  delete env.NODE_OPTIONS;
  const next = spawn(
    process.execPath,
    [nextBin, 'dev', '--hostname', '127.0.0.1', '--port', String(DEV_NEXT_PORT)],
    { cwd: appDir, env, stdio: ['ignore', 'inherit', 'inherit'] },
  );
  process.stdout.write(`portal: http://localhost:${String(DEV_ORIGIN_PORT)}\n`);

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
  process.stderr.write(`dev:origin: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
