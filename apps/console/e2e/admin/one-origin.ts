// The proxy of 1 origin of the console e2e tests (planner decisions D1 and D14). In production the
// load balancer does this (design §16.1). A path that starts with /admin/v1/ goes to the admin
// group, each other path to the console server. The proxy adds the remote address at the end of
// X-Forwarded-For and copies each other header, the method, the body and the answer as they are.
// An upstream that does not answer gives 502 with an empty body. It has no other logic.
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';

export interface Upstreams {
  api: string; // the origin of the admin group, for example http://127.0.0.1:3107
  console: string; // the origin of the console server, for example http://127.0.0.1:3106
}

export interface StartedOneOrigin {
  close(): Promise<void>;
}

const API_PREFIX = '/admin/v1/';

function forwardedFor(req: IncomingMessage): string {
  const remote = req.socket.remoteAddress ?? '';
  const before = req.headers['x-forwarded-for'];
  const text = Array.isArray(before) ? before.join(', ') : before;
  return text === undefined || text === '' ? remote : `${text}, ${remote}`;
}

function forward(upstreams: Upstreams, req: IncomingMessage, res: ServerResponse): void {
  const path = req.url ?? '/';
  const target = new URL(path.startsWith(API_PREFIX) ? upstreams.api : upstreams.console);
  const headers = { ...req.headers, 'x-forwarded-for': forwardedFor(req) };
  const upstream = request(
    { hostname: target.hostname, port: target.port, method: req.method, path, headers },
    (answer) => {
      // An answer that breaks off ends the answer to the browser.
      answer.on('error', () => {
        res.destroy();
      });
      // The raw headers keep each Set-Cookie line and the order of the headers.
      res.writeHead(answer.statusCode ?? 502, answer.statusMessage, answer.rawHeaders);
      answer.pipe(res);
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  // A browser that stops a request must not stop the proxy: each stream error ends the other side.
  req.on('error', () => {
    upstream.destroy();
  });
  res.on('error', () => {
    upstream.destroy();
  });
  req.pipe(upstream);
}

export async function startOneOrigin(
  port: number,
  upstreams: Upstreams,
): Promise<StartedOneOrigin> {
  const server = createServer((req, res) => {
    forward(upstreams, req, res);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
