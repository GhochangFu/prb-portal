// The security headers and the redirects of the portal with no session (R1-35, design §16). Each
// request goes with node:http: a browser and the request fixture change a path that cannot be
// decoded, and they do not send a Host of another site.
import { request } from 'node:http';
import { expect, test } from '@playwright/test';
import { BASE_URL } from './helpers';

const OTHER_HOST = 'evil.example';

interface Sent {
  method?: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}

interface Answer {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/** Sends the path as it is, follows no redirect, and gives the answer. */
function send({ method = 'GET', path, headers = {}, body }: Sent): Promise<Answer> {
  const { hostname, port } = new URL(BASE_URL);
  return new Promise((resolve, reject) => {
    const req = request({ hostname, port, method, path, headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        resolve({
          status: res.statusCode ?? 0,
          headers: Object.fromEntries(
            Object.entries(res.headers).map(([name, value]) => [name, String(value)]),
          ),
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

// The headers of next.config.ts for each path.
const FIXED_HEADERS = {
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};
// The same value as apps/console/next.config.ts.
const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=()';

// A text of the server that a person must not see: a file path, a stack line, an error name.
const TECHNICAL = [
  /node_modules/,
  /\/home\/|\/app\/apps\//,
  /webpack/i,
  /\.tsx?\b/,
  /\n\s+at \S+/,
  /\b(?:URIError|TypeError|ReferenceError|SyntaxError)\b/,
  /ECONNREFUSED|URI malformed/,
];

interface Case extends Sent {
  name: string;
  status: number;
}

// One answer of each kind of TC-R1-35-32.
const CASES: readonly Case[] = [
  { name: 'an unknown page', path: '/no-such-page', status: 404 },
  { name: 'an unknown page in Bengali', path: '/bn/no-such-page', status: 404 },
  { name: 'a redirect of a page', path: '/dashboard', status: 307 },
  { name: 'a redirect of a route', method: 'POST', path: '/display', status: 303 },
  { name: 'a wrong method on /display', method: 'PUT', path: '/display', status: 405 },
  { name: 'a wrong method on /api/health', method: 'DELETE', path: '/api/health', status: 405 },
  { name: 'a static file', path: '/fonts/public-sans-latin-400-normal.woff2', status: 200 },
  { name: 'a path that cannot be decoded', path: '/%E0%A4%A', status: 404 },
  { name: 'a path with a bad byte', path: '/%ff', status: 404 },
];

test('TC-R1-35-32 each answer with no session has the security headers and no technical detail', async () => {
  for (const { name, status, ...sent } of CASES) {
    const answer = await send(sent);
    expect(answer.status, name).toBe(status);
    expect(answer.headers, name).toMatchObject(FIXED_HEADERS);
    const csp = answer.headers['content-security-policy'] ?? '';
    expect(csp, name).toContain("default-src 'self'");
    expect(csp, name).toContain("frame-ancestors 'none'");
    expect(csp, name).not.toContain("'unsafe-inline'");
    expect(answer.headers['x-powered-by'], name).toBeUndefined();
    for (const pattern of TECHNICAL) expect(answer.body, name).not.toMatch(pattern);
  }
});

test('TC-R1-35-32 each answer with no session has the Permissions-Policy header', async () => {
  for (const { name, status, ...sent } of CASES) {
    const answer = await send(sent);
    expect(answer.status, name).toBe(status);
    expect.soft(answer.headers['permissions-policy'], name).toBe(PERMISSIONS_POLICY);
  }
});

// The redirects of the portal with no session, and the Location of each one.
const REDIRECTS: readonly (Sent & { location: string })[] = [
  { path: '/dashboard', location: '/log-in?returnTo=%2Fdashboard' },
  { path: '/bn/dashboard', location: '/bn/log-in?returnTo=%2Fbn%2Fdashboard' },
  { path: '/log-in/', location: '/log-in' },
  // 2 slashes: a Location that starts with // is a link to another site.
  { path: `//${OTHER_HOST}/x`, location: `/${OTHER_HOST}/x` },
  { method: 'POST', path: '/display', body: 'returnTo=%2Flog-in', location: '/log-in' },
  {
    method: 'POST',
    path: '/display',
    body: `returnTo=${encodeURIComponent(`//${OTHER_HOST}/x`)}`,
    location: '/',
  },
];

// The headers that can name another site. The first one is the control request.
const HOST_HEADERS: readonly Record<string, string>[] = [
  {},
  { Host: OTHER_HOST },
  { 'X-Forwarded-Host': OTHER_HOST, 'X-Forwarded-Proto': 'https' },
  { Host: OTHER_HOST, 'X-Forwarded-Host': OTHER_HOST },
  { Forwarded: `host=${OTHER_HOST};proto=https` },
];

test('TC-R1-35-33 no redirect of the portal goes to the host of the request headers', async () => {
  for (const { location, ...sent } of REDIRECTS) {
    for (const hostHeaders of HOST_HEADERS) {
      const name = `${sent.path} ${JSON.stringify(hostHeaders)}`;
      const answer = await send({
        ...sent,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...hostHeaders },
      });
      expect([303, 307, 308], name).toContain(answer.status);
      const target = answer.headers.location ?? '';
      expect(target, name).not.toBe('');
      expect(new URL(target, BASE_URL).origin, name).toBe(BASE_URL);
      expect(target.replace(BASE_URL, ''), name).toBe(location);
      // Next.js sends the target in the Refresh header too.
      const refresh = answer.headers.refresh;
      if (refresh !== undefined) expect(refresh, name).toBe(`0;url=${target}`);
    }
  }
});
