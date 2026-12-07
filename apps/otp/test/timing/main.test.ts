// The built entry file of the OTP service (dist/main.js) as a process (TC-R1-05-73 (d)). The test
// measures how long the process takes to stop, so it runs in the timing run, alone, after the
// parallel run of all packages (TC-R1-01-51).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const mainJs = fileURLToPath(new URL('../../dist/main.js', import.meta.url));

describe('main.js', () => {
  it('TC-R1-05-73 (d) main.js stops with exit code 1 and writes only the names', async () => {
    const child = spawn(process.execPath, [mainJs], {
      env: { PATH: process.env.PATH },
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
    expect(stdout).toBe('');
    expect(stderr).toBe(
      'Invalid or missing settings: NODE_ENV, OTP_PORT, REDIS_URL, LOG_LEVEL, OTP_HMAC_KEY, NOTIFY_JOB_KEY\n',
    );
  });
});
