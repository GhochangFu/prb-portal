import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const mainJs = fileURLToPath(new URL('../dist/main.js', import.meta.url));

describe('main.js', () => {
  it('TC-R1-01-29 stops with exit code 1 on a bad setting and does not show a secret', async () => {
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        API_GROUP: 'public',
        PORT: '39123',
        CENTRAL_DATABASE_URL: 'postgres://prb_app:S3cr3t-Pw9@localhost:5432/prb_central',
        REDIS_URL: 'redis://localhost:6379',
        LOG_LEVEL: 'info',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    const started = Date.now();
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    expect(code).toBe(1);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(stderr).toContain('API_GROUP');
    expect(stderr + stdout).not.toContain('S3cr3t-Pw9');
    // Nothing listens on PORT: a connection is refused.
    const refused = await new Promise<boolean>((resolve) => {
      const socket = connect(39123, '127.0.0.1');
      socket.on('connect', () => {
        socket.destroy();
        resolve(false);
      });
      socket.on('error', () => {
        resolve(true);
      });
    });
    expect(refused).toBe(true);
  });
});
