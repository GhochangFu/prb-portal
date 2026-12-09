import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { startEntry, waitForHttp } from './entry-process.js';
import { freePort } from './free-port.js';

function script(text: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'entry-')), 'main.mjs');
  writeFileSync(file, text);
  return file;
}

describe('startEntry', () => {
  it('TC-R1-40-94 (entry) the output, the exit code and the signal of a child process', async () => {
    const ok = startEntry(
      script(
        "process.stdout.write('out\\n'); process.stderr.write(process.env.X + '\\n'); process.exit(3);",
      ),
      { X: 'x-1' },
    );
    const result = await ok.exited;
    expect(result.code).toBe(3);
    expect(ok.stdout()).toBe('out\n');
    expect(ok.stderr()).toBe('x-1\n');
    expect(ok.running()).toBe(false);
    ok.signal('SIGTERM');
    await ok.kill();

    const port = await freePort();
    const server = startEntry(
      script(
        `import { createServer } from 'node:http';
         createServer((q, s) => s.end('ok')).listen(${String(port)}, '127.0.0.1');
         process.once('SIGTERM', () => process.exit(0));`,
      ),
      { PATH: process.env.PATH },
    );
    await waitForHttp(`http://127.0.0.1:${String(port)}/`);
    expect(server.running()).toBe(true);
    server.signal('SIGTERM');
    expect((await server.exited).code).toBe(0);

    const stuck = startEntry(script('setInterval(() => undefined, 1000);'), {}, 200);
    expect((await stuck.exited).code).toBe(null);
    const killed = startEntry(script('setInterval(() => undefined, 1000);'), {});
    await killed.kill();
    expect(killed.running()).toBe(false);
  });

  it('TC-R1-40-94 (wait) waitForHttp waits for the status and stops at the time limit', async () => {
    const port = await freePort();
    const http = createServer((_q, s) => {
      s.statusCode = 503;
      s.end();
    });
    await new Promise<void>((resolve) => http.listen(port, '127.0.0.1', resolve));
    try {
      await waitForHttp(`http://127.0.0.1:${String(port)}/`, 503);
      await expect(waitForHttp(`http://127.0.0.1:${String(port)}/`, 200, 300)).rejects.toThrow(
        'no answer 200',
      );
    } finally {
      await new Promise((resolve) => http.close(resolve));
    }
  });
});
