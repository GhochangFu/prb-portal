// R1-151 point 3 in the browser, the parts with no service: a server of the portal with the setting
// PORTAL_BENGALI off. The other browser tests run with the setting on (playwright.config.ts).
import { request as httpRequest } from 'node:http';
import { findReflowProblems } from '@prb/ui/testing';
import { expect, test } from '@playwright/test';
import { expectNoBengaliOption } from './bengali-off';
import { allowAxeTime, axeViolations, V1280, V390 } from './helpers';
import { type NextProcess, startNext } from './next-process';

const PORT = 3114;
let server: NextProcess | undefined;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(60_000);
  const started = startNext('start', PORT, { PORTAL_BENGALI: '0' });
  server = started;
  await expect.poll(started.health, { timeout: 40_000 }).toBe(200);
});

test.afterAll(async () => {
  await server?.stop();
});

interface Answer {
  status: number;
  location: string | undefined;
  headers: string;
}

/** The answer of 1 raw path, with the Host header of the public site. */
function answerTo(path: string, method = 'GET'): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        headers: { Host: 'portal.example', 'X-Forwarded-Proto': 'https' },
      },
      (res) => {
        res.resume();
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            location: res.headers.location,
            headers: JSON.stringify(res.headers),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

for (const viewport of [V1280, V390]) {
  test(`TC-R1-151-31 the open pages have no Bengali option (${String(viewport.width)} px)`, async ({
    page,
  }) => {
    allowAxeTime();
    await page.setViewportSize(viewport);
    for (const path of ['/', '/help', '/sitemap', '/log-in', '/sign-up', '/no-such-page']) {
      await page.goto(`${server?.origin ?? ''}${path}`);
      const menu = page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true });
      if (await menu.isVisible()) {
        await expect(async () => {
          if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
          await expect(menu).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
        }).toPass();
      }
      await expectNoBengaliOption(page, path);
      expect(await page.evaluate(findReflowProblems, viewport.width), path).toEqual([]);
      expect(await axeViolations(page), path).toEqual([]);
    }
  });
}

test('TC-R1-151-34 the redirect is temporary and stays on the portal', async () => {
  for (const [path, location] of [
    ['/bn', '/'],
    ['/bn?a=1', '/?a=1'],
    ['/bn/drives?page=2', '/drives?page=2'],
    ['/bn/help', '/help'],
    ['/bn/no-such-page', '/no-such-page'],
  ] as const) {
    for (const method of ['GET', 'HEAD']) {
      const answer = await answerTo(path, method);
      expect(answer.status, `${method} ${path}`).toBe(307);
      expect(answer.location, `${method} ${path}`).toBe(location);
      expect(answer.headers, `${method} ${path}`).not.toMatch(/127\.0\.0\.1|localhost|3114/);
    }
  }
  // Each step of the chain is a path of the portal. The first step of Next.js only corrects the
  // slashes of the path.
  for (const start of ['/bn//evil.example', '/bn/\\evil.example', '//bn/help', '/bn/help/']) {
    let path = start;
    for (let step = 0; step < 5; step += 1) {
      const answer = await answerTo(path);
      if (answer.location === undefined) break;
      const target = new URL(answer.location, 'https://portal.example');
      expect(target.origin, `${start} step ${String(step + 1)}`).toBe('https://portal.example');
      expect(answer.location, start).toMatch(/^\/(?![/\\])/);
      path = target.pathname + target.search;
    }
    expect(path, start).not.toMatch(/^\/bn(?:\/|$)/);
  }
});
