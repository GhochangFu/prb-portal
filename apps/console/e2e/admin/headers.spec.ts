// The headers of the console pages (R1-24 Task 11, TC-R1-24-68): no cache, no frame, a CSP with
// a nonce, and only the cookies of the console.
import type { APIResponse } from '@playwright/test';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, UA } from './ports';
import { PENDING_COOKIE, STAFF_COOKIE } from './world';

const NO_REDIRECT = { maxRedirects: 0 };
const ALLOWED_COOKIES = [STAFF_COOKIE, PENDING_COOKIE, 'prb_theme', 'prb_text_size'];

function expectPageHeaders(res: APIResponse, path: string): void {
  const headers = res.headers();
  expect(headers['cache-control'], path).toContain('no-store');
  expect(headers['x-frame-options'], path).toBe('DENY');
  expect(headers['permissions-policy'], path).toBe('camera=(), microphone=(), geolocation=()');
  const csp = headers['content-security-policy'] ?? '';
  expect(csp, path).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
  const directives = csp.split(';').map((part) => part.trim());
  expect(directives, path).toContain("connect-src 'self'");
  const scriptSrc = directives.find((part) => part.startsWith('script-src ')) ?? '';
  expect(scriptSrc, path).toMatch(/'nonce-/);
  expect(scriptSrc, path).not.toContain("'unsafe-inline'");
  const names = res
    .headersArray()
    .filter((header) => header.name.toLowerCase() === 'set-cookie')
    .map((header) => header.value.split('=', 1)[0]?.trim());
  for (const name of names) expect(ALLOWED_COOKIES, `${path}: ${name ?? ''}`).toContain(name);
}

test('TC-R1-24-68 each page has no-store, DENY, a CSP with a nonce and only the console cookies', async ({
  request,
  world,
  playwright,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.seed('SA1');
  await world.logIn({ request }, 'PA1');

  for (const path of ['/sign-in', '/account/password', '/dashboard?drive=kpsi26', '/']) {
    const res = await request.get(path, NO_REDIRECT);
    expect(res.status(), path).toBeLessThan(400);
    expectPageHeaders(res, path);
  }

  // /sign-in/code with the pending cookie of a second account.
  const second = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    const step = await world.stepOne({ request: second }, 'SA1');
    expect(step.status()).toBe(200);
    const res = await second.get('/sign-in/code', NO_REDIRECT);
    expect(res.status()).toBe(200);
    expectPageHeaders(res, '/sign-in/code');

    // R1-106: the staff account pages, which only the super admin can open.
    await world.logIn({ request: second }, 'SA1');
    for (const path of ['/staff', '/staff/new']) {
      const page = await second.get(path, NO_REDIRECT);
      expect(page.status(), path).toBe(200);
      expectPageHeaders(page, path);
    }
  } finally {
    await second.dispose();
  }
});
