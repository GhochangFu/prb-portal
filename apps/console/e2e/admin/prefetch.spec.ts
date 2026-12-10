// A prefetch request (the header Next-Router-Prefetch, or Purpose: prefetch) is a page request:
// any client can send these headers, so proxy.ts checks it as each other page request (the
// session, the cookie of a sign-in step, the CSP and no-store). The requests go to the console
// with no browser (the fixture `request`); no redirect is followed.
import type { APIResponse } from '@playwright/test';
import { expect, test } from './fixtures';
import { E2E_ORIGIN } from './ports';

const NO_REDIRECT = { maxRedirects: 0 };
const PREFETCH: Record<string, string>[] = [
  { 'next-router-prefetch': '1' },
  { purpose: 'prefetch' },
];

// The path and the query of the Location header.
function location(res: APIResponse): string {
  return new URL(res.headers().location ?? '', E2E_ORIGIN).toString().slice(E2E_ORIGIN.length);
}

test('TC-R1-24-24 (prefetch) a prefetch request with no cookie goes to the sign-in page', async ({
  request,
}) => {
  for (const headers of PREFETCH) {
    const name = JSON.stringify(headers);
    const password = await request.get('/account/password', { ...NO_REDIRECT, headers });
    expect(password.status(), name).toBe(303);
    expect(location(password), name).toBe('/sign-in?returnTo=%2Faccount%2Fpassword');
    expect(password.headers()['cache-control'], name).toContain('no-store');
    expect(password.headers()['content-security-policy'], name).toMatch(/'nonce-/);

    for (const path of ['/sign-in/set-up', '/sign-in/recovery-codes']) {
      const step = await request.get(path, { ...NO_REDIRECT, headers });
      expect(step.status(), `${path} ${name}`).toBe(303);
      expect(location(step), `${path} ${name}`).toBe('/sign-in');
    }
  }
});

test('TC-R1-24-68 (prefetch) a prefetch request with a session has the CSP and no-store', async ({
  request,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');
  for (const headers of PREFETCH) {
    const name = JSON.stringify(headers);
    const res = await request.get('/dashboard?drive=kpsi26', { ...NO_REDIRECT, headers });
    expect(res.status(), name).toBe(200);
    expect(res.headers()['cache-control'], name).toContain('no-store');
    const csp = res.headers()['content-security-policy'] ?? '';
    expect(csp, name).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+'/);
    expect(res.headers()['x-request-id'], name).toMatch(/^[0-9a-f-]{36}$/);
  }
});
