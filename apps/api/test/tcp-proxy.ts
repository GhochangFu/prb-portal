// A small TCP proxy of the tests in front of a server (PostgreSQL): its stop closes the port and each
// connection, so an app sees a server that does not answer. This file is test support (no test).
import { connect, createServer, type Server as TcpServer, type Socket } from 'node:net';

export interface Proxy {
  url: string;
  stop(): Promise<void>;
  start(): Promise<void>;
}

// A TCP proxy on 127.0.0.1 before the server of the URL. The test runs the closers at its end.
export async function proxyOf(target: string, closers: (() => Promise<unknown>)[]): Promise<Proxy> {
  const to = new URL(target);
  const sockets = new Set<Socket>();
  const keep = (socket: Socket): void => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
  };
  const server: TcpServer = createServer((client) => {
    const upstream = connect(Number(to.port), to.hostname);
    keep(client);
    keep(upstream);
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
    client.pipe(upstream);
    upstream.pipe(client);
  });
  const listen = (port: number): Promise<void> =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  await listen(0);
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  const { port } = address;
  const stop = (): Promise<void> =>
    new Promise((resolve) => {
      server.close(() => {
        resolve();
      });
      for (const socket of sockets) socket.destroy();
    });
  closers.push(() => (server.listening ? stop() : Promise.resolve()));
  const url = new URL(target);
  url.hostname = '127.0.0.1';
  url.port = String(port);
  return { url: url.href, stop, start: () => listen(port) };
}
