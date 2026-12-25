// A TCP proxy of the tests in front of PostgreSQL (the pattern of `apps/api/test/tcp-proxy.ts`).
// After `stall` it forwards nothing and gives no error, as a dead connection.
import { connect, createServer } from 'node:net';
import type { Socket } from 'node:net';

export interface StallProxy {
  url: string;
  stall(): void;
  /** The old connections end, and new ones work. */
  resume(): void;
  stop(): Promise<void>;
}

export async function stallProxy(target: string): Promise<StallProxy> {
  const to = new URL(target);
  const sockets = new Set<Socket>();
  let stalled = false;
  const link = (from: Socket, other: Socket): void => {
    sockets.add(from);
    from.on('data', (data) => {
      if (!stalled) {
        other.write(data);
      }
    });
    from.on('error', () => from.destroy());
    from.on('close', () => {
      sockets.delete(from);
      other.destroy();
    });
  };
  const server = createServer((client) => {
    const upstream = connect(Number(to.port), to.hostname);
    link(client, upstream);
    link(upstream, client);
  });
  const end = (): void => {
    for (const socket of sockets) {
      socket.destroy();
    }
  };
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('no port');
  }
  const url = new URL(target);
  url.hostname = '127.0.0.1';
  url.port = String(address.port);
  return {
    url: url.href,
    stall: () => {
      stalled = true;
    },
    resume: () => {
      end();
      stalled = false;
    },
    stop: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        end();
      }),
  };
}
