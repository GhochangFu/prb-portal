// The reverse proxy of the portal e2e tests (planner decision P16): 1 origin for the browser. In
// production the CDN or the ingress does this (design §16.1). A path that starts with
// /candidate/v1/otp/ goes to the OTP service O, each other path that starts with /candidate/v1/
// (also /candidate/v1/bot-check/challenge) to the candidate group C, and each other path to
// `next start`. The proxy adds the remote address at the end of X-Forwarded-For (it is the second
// of the 2 trusted hops of C and O, services.ts; the entry that a browser context sets is the
// entry of the first hop, the CDN in production) and copies each
// other header, the method, the body and the answer as they are. It also forwards a web socket (an
// HTTP upgrade) by the same rule: `next dev` of the script dev:origin needs its web socket. It has
// no other logic.
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { connect } from 'node:net';
import type { Duplex } from 'node:stream';

// The ports of the profile tests. The portal (next start) has 3101 (playwright.config.ts), the
// e2e tests of apps/console 3102 and of apps/ui-gallery 3103.
export const PROXY_PORT = 3100;
export const PORTAL_PORT = 3101;
export const API_PORT = 3104; // the candidate group C
export const OTP_PORT = 3105; // the OTP service O
export const FILES_PORT = 3111; // the file store S (R1-15): the portal reads its origin at its start
// The origin of S for the browser: FILES_S3_PUBLIC_ENDPOINT of C and of the portal.
export const FILES_ORIGIN = `http://127.0.0.1:${String(FILES_PORT)}`;
// The origin of the browser: PORTAL_ORIGIN of C and O (NODE_ENV=test allows http:, R1-06 P7).
export const E2E_ORIGIN = `http://localhost:${String(PROXY_PORT)}`;

export interface Upstreams {
  api: string; // the origin of C, for example http://127.0.0.1:3104
  otp: string; // the origin of O, for example http://127.0.0.1:3105
  portal: string; // the origin of next start, for example http://127.0.0.1:3101
  // For a second proxy only (R1-151): the Origin header that C and O get in place of the origin of
  // this proxy, because they accept 1 origin. A different Origin header goes on as it is.
  originFor?: { own: string; sent: string };
}

export interface StartedProxy {
  close(): Promise<void>;
}

const API_PREFIX = '/candidate/v1/';
const OTP_PREFIX = '/candidate/v1/otp/';

function forwardedFor(req: IncomingMessage): string {
  const remote = req.socket.remoteAddress ?? '';
  const before = req.headers['x-forwarded-for'];
  const text = Array.isArray(before) ? before.join(', ') : before;
  return text === undefined || text === '' ? remote : `${text}, ${remote}`;
}

// The origin of the service of the path.
function upstreamOf(upstreams: Upstreams, path: string): string {
  if (path.startsWith(OTP_PREFIX)) return upstreams.otp;
  return path.startsWith(API_PREFIX) ? upstreams.api : upstreams.portal;
}

function forward(upstreams: Upstreams, req: IncomingMessage, res: ServerResponse): void {
  const path = req.url ?? '/';
  const target = new URL(upstreamOf(upstreams, path));
  const headers = { ...req.headers, 'x-forwarded-for': forwardedFor(req) };
  const { originFor } = upstreams;
  if (originFor !== undefined && path.startsWith(API_PREFIX) && headers.origin === originFor.own) {
    headers.origin = originFor.sent;
  }
  const upstream = request(
    {
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path,
      headers,
    },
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
  // A browser that stops a request (an abort) must not stop the test runner: each stream error
  // ends the other side.
  req.on('error', () => {
    upstream.destroy();
  });
  res.on('error', () => {
    upstream.destroy();
  });
  req.pipe(upstream);
}

// A web socket: the request line and the raw headers go to the upstream as they are, then the 2
// sockets are joined.
function forwardUpgrade(upstreams: Upstreams, req: IncomingMessage, socket: Duplex, head: Buffer) {
  const target = new URL(upstreamOf(upstreams, req.url ?? '/'));
  const upstream = connect(Number(target.port), target.hostname, () => {
    const lines = [`${req.method ?? 'GET'} ${req.url ?? '/'} HTTP/${req.httpVersion}`];
    for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
      lines.push(`${req.rawHeaders[i] ?? ''}: ${req.rawHeaders[i + 1] ?? ''}`);
    }
    upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
    if (head.length > 0) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on('error', () => {
    socket.destroy();
  });
  socket.on('error', () => {
    upstream.destroy();
  });
}

export async function startProxy(port: number, upstreams: Upstreams): Promise<StartedProxy> {
  const server = createServer((req, res) => {
    forward(upstreams, req, res);
  });
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    forwardUpgrade(upstreams, req, socket, head);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    // The browser and the API client of Playwright try each address of localhost.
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
