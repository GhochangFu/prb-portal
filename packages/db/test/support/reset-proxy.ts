// A TCP proxy in front of the test server. resetAll() ends each open connection with a TCP reset
// (RST) to the client side: the client gets ECONNRESET while its connection is in use, as when a
// network link breaks.
import { createConnection, createServer, type Socket } from 'node:net';

export interface ResetProxy {
  host: string;
  port: number;
  resetAll(): void;
  close(): Promise<void>;
}

export async function startResetProxy(target: { host: string; port: number }): Promise<ResetProxy> {
  const pairs = new Set<[Socket, Socket]>();
  const server = createServer((client) => {
    const upstream = createConnection(target.port, target.host);
    const pair: [Socket, Socket] = [client, upstream];
    pairs.add(pair);
    client.on('error', () => undefined);
    upstream.on('error', () => undefined);
    client.on('close', () => {
      upstream.destroy();
      pairs.delete(pair);
    });
    upstream.on('close', () => client.destroy());
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    host: '127.0.0.1',
    port,
    resetAll() {
      for (const [client, upstream] of pairs) {
        client.resetAndDestroy();
        upstream.destroy();
      }
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}
