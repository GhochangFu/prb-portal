import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { freePort } from './free-port.js';

// The system gives the ports of its own range (Linux: 32768 to 60999) to each outgoing connection
// and to each listen(0). In CI, one of them took the port of a container before Docker bound it
// (run 51095717515).
const FIRST = 20_000;
const LAST = 32_767;

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** freePort looks at `port` first. */
function lookFirstAt(port: number): void {
  vi.spyOn(Math, 'random').mockReturnValue((port - FIRST + 0.5) / (LAST - FIRST + 1));
}

function listen(port: number): Promise<Server | undefined> {
  const server = createServer();
  return new Promise((resolve) => {
    server.once('error', () => {
      resolve(undefined);
    });
    server.listen(port, () => {
      resolve(server);
    });
  });
}

/** A TCP server of the test on a port of the range. */
async function takenPort(): Promise<number> {
  for (let port = FIRST; port <= LAST; port += 1) {
    const server = await listen(port);
    if (server === undefined) continue;
    cleanups.push(() => new Promise((resolve) => server.close(resolve)));
    return port;
  }
  throw new Error('no port for the test');
}

/** The port that another process gets from freePort. The process runs until the end of the test. */
async function portOfOtherProcess(): Promise<number> {
  const url = new URL('./free-port.ts', import.meta.url).href;
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const { freePort } = await import(${JSON.stringify(url)});
       console.log(await freePort());
       setInterval(() => undefined, 1000);`,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const exited = new Promise((resolve) => child.once('exit', resolve));
  cleanups.push(() => {
    child.kill('SIGKILL');
    return exited;
  });
  return new Promise((resolve, reject) => {
    child.stdout.once('data', (data: Buffer) => {
      resolve(Number(data.toString()));
    });
    void exited.then(() => {
      reject(new Error('the other process stopped'));
    });
  });
}

describe('freePort', () => {
  it('TC-R1-01-102 (a) gives a port that the system does not give to other sockets', async () => {
    for (let i = 0; i < 20; i += 1) {
      const port = await freePort();
      expect(port).toBeGreaterThanOrEqual(FIRST);
      expect(port).toBeLessThanOrEqual(LAST);
      // The caller can use it.
      const server = await listen(port);
      expect(server).toBeDefined();
      await new Promise((resolve) => server?.close(resolve));
    }
  });

  it('TC-R1-01-102 (b) does not give a port with a server', async () => {
    const taken = await takenPort();
    lookFirstAt(taken);
    const port = await freePort();
    expect(port).not.toBe(taken);
    expect(port).toBeGreaterThanOrEqual(FIRST);
    expect(port).toBeLessThanOrEqual(LAST);
  });

  it('TC-R1-01-102 (c) does not give a port 2 times, also when no server uses it yet', async () => {
    lookFirstAt(FIRST);
    const first = await freePort();
    lookFirstAt(first);
    const second = await freePort();
    expect(second).not.toBe(first);
    expect(second).toBeGreaterThanOrEqual(FIRST);
    expect(second).toBeLessThanOrEqual(LAST);
  });

  it('TC-R1-01-102 (d) does not give the port of another test process', async () => {
    const other = await portOfOtherProcess();
    expect(other).toBeGreaterThanOrEqual(FIRST);
    expect(other).toBeLessThanOrEqual(LAST);
    lookFirstAt(other);
    expect(await freePort()).not.toBe(other);
  });
});
