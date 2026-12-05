// TC-R1-01-36 and TC-R1-01-37: checks of the built images. Run after `docker build`:
//   IMAGES=api,worker,portal,console pnpm --filter @prb/repo-tests test:images
// The image name is `${IMAGE_REPO}-<app>:${IMAGE_TAG}` (default `prb-portal-<app>:local`).
// The build must run with a file `.env` that has `SECRET_PROBE=probe-value-1` in the
// repository root, so that the test can show that no `.env` content goes into an image.
import { execFileSync, spawnSync } from 'node:child_process';
import { startPostgres, startRedis, type StartedService } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ALL = ['api', 'worker', 'portal', 'console'] as const;
const apps = (process.env.IMAGES ?? ALL.join(','))
  .split(',')
  .map((a) => a.trim())
  .filter(Boolean);
const repo = process.env.IMAGE_REPO ?? 'prb-portal';
const tag = process.env.IMAGE_TAG ?? 'local';
const image = (app: string) => `${repo}-${app}:${tag}`;

function run(app: string, script: string): string {
  return execFileSync('docker', ['run', '--rm', '--entrypoint', 'sh', image(app), '-c', script], {
    encoding: 'utf8',
  });
}

describe.each(apps)('image %s', (app) => {
  it('TC-R1-01-36 runs as a user that is not root and holds no secret file', () => {
    const uid = execFileSync('docker', ['run', '--rm', '--entrypoint', 'id', image(app), '-u'], {
      encoding: 'utf8',
    }).trim();
    expect(uid).not.toBe('0');
    expect(
      run(app, 'find . -name ".env" -o -name ".env.*" -o -name "*.pem" -o -name "*.key"').trim(),
    ).toBe('');
    expect(run(app, 'grep -r probe-value-1 . ; echo done').trim()).toBe('done');
  });
});

describe.runIf(apps.includes('api'))('api image', () => {
  let postgres: StartedService;
  let redis: StartedService;

  beforeAll(async () => {
    [postgres, redis] = await Promise.all([startPostgres(), startRedis()]);
  });

  afterAll(async () => {
    await Promise.all([postgres.stop(), redis.stop()]);
  });

  async function get(port: number, path: string): Promise<Response> {
    const end = Date.now() + 30_000;
    for (;;) {
      try {
        return await fetch(`http://127.0.0.1:${String(port)}${path}`);
      } catch (e) {
        if (Date.now() > end) throw e;
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }

  it.each([
    ['admin', 'candidate', 3201],
    ['candidate', 'admin', 3202],
  ] as const)('TC-R1-01-37 group %s serves its routes only', async (group, other, port) => {
    const name = `prb-api-test-${group}`;
    execFileSync('docker', [
      'run',
      '--detach',
      '--rm',
      '--name',
      name,
      '--network',
      'host',
      '-e',
      'NODE_ENV=production',
      '-e',
      `API_GROUP=${group}`,
      '-e',
      `PORT=${String(port)}`,
      '-e',
      'LOG_LEVEL=warn',
      '-e',
      `CENTRAL_DATABASE_URL=${postgres.url}`,
      '-e',
      `REDIS_URL=${redis.url}`,
      image('api'),
    ]);
    try {
      const own = await get(port, `/${group}/v1/meta`);
      expect(own.status).toBe(200);
      expect(await own.json()).toEqual({ group });
      expect((await get(port, `/${other}/v1/meta`)).status).toBe(404);
    } finally {
      spawnSync('docker', ['stop', name]);
    }
  });
});
