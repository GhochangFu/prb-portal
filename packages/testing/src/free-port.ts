// A free TCP port of the host. A container gets a fixed host port, so that its URL stays the same
// after docker stop and docker start. Between freePort() and the bind of Docker, and while the
// container is stopped, no server uses the port. So nothing else may get it in that time:
// - The system gives its own port range (Linux: 32768 to 60999) to outgoing connections and to
//   listen(0). The ports here are below that range.
// - Other test processes call freePort() at the same time. The process holds the UDP port of the
//   same number until it ends: only 1 process can bind it, and a TCP server does not need it.
import { createSocket, type Socket } from 'node:dgram';
import { createServer } from 'node:net';

const FIRST = 20_000;
const COUNT = 12_768; // to 32767

/** The UDP port, or undefined when another call holds it. It does not keep the process alive. */
function hold(port: number): Promise<Socket | undefined> {
  const socket = createSocket('udp4');
  return new Promise((resolve) => {
    socket.once('error', () => {
      socket.close();
      resolve(undefined);
    });
    socket.bind({ port, exclusive: true }, () => {
      socket.unref();
      resolve(socket);
    });
  });
}

function hasNoServer(port: number): Promise<boolean> {
  const server = createServer();
  return new Promise((resolve) => {
    server.once('error', () => {
      resolve(false);
    });
    server.listen(port, () => {
      server.close(() => {
        resolve(true);
      });
    });
  });
}

export async function freePort(): Promise<number> {
  const start = Math.floor(Math.random() * COUNT);
  for (let i = 0; i < COUNT; i += 1) {
    const port = FIRST + ((start + i) % COUNT);
    const held = await hold(port);
    if (held === undefined) continue;
    if (await hasNoServer(port)) return port;
    held.close();
  }
  throw new Error('no free port for a test');
}
