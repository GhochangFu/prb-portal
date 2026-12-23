// The home page and the public route (R1-97 Task A10): no value of a candidate in a public page or
// in a log, and the limit of 1 address does not stop the home page.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { PORTAL_LOG } from '../../portal-server';
import { API_PORT } from '../proxy';
import { readState } from '../state';
import { A1, A2, type AccountInput, ORIGIN } from '../world';
import { C1, expect, NAMES, panels, test } from './home-world';

const PUB = `http://127.0.0.1:${String(API_PORT)}/candidate/v1/public/drives`;

/** The new text of the logs of the portal, the API and the OTP service after `before`. */
async function readLogs(): Promise<string[]> {
  const dir = readState()?.dir;
  if (dir === undefined) throw new Error('the setup project of the profile tests did not run');
  const files = [PORTAL_LOG, join(dir, 'api.log'), join(dir, 'otp.log')];
  return Promise.all(files.map((file) => readFile(file, 'utf8')));
}

test('TC-R1-97-38 no candidate value in a public page', async ({
  page,
  browser,
  world,
  drives,
}) => {
  await drives.setClock(C1);
  const before = await readLogs();
  const registrations = new Map<AccountInput, string>();
  for (const input of [A1, A2]) {
    registrations.set(input, (await world.seedAccount(input)).registrationNo);
  }
  const valuesOf = (input: AccountInput): string[] => [
    input.name,
    input.mobile,
    input.mobile.slice(-4),
    input.email,
    input.dateOfBirth,
    registrations.get(input) ?? 'no registration number',
  ];

  const open = async (shown: Page): Promise<{ html: string; main: string }> => {
    let html = '';
    let main = '';
    for (const path of ['/', '/bn']) {
      const res = await shown.goto(path);
      expect(res?.status(), path).toBe(200);
      expect(res?.headers()['cache-control'], path).toBe('no-store');
      html += (await res?.text()) ?? '';
      html += await shown.content();
      main += await shown.locator('main').innerHTML();
    }
    await expect(panels(shown)).toHaveCount(1);
    return { html: html.toLowerCase(), main: main.toLowerCase() };
  };
  const expectNone = (text: string, values: readonly string[], label: string): void => {
    for (const value of values)
      expect(text, `${label} ${value}`).not.toContain(value.toLowerCase());
  };

  const visitor = await browser.newContext({ baseURL: ORIGIN });
  const second = await browser.newContext({ baseURL: ORIGIN });
  const visitorPage = await visitor.newPage();
  const secondPage = await second.newPage();
  await world.logIn(page, A1);
  await world.logIn(secondPage, A2);

  const of1 = await open(page);
  // The header of a session has the registration number: the check below can find a value.
  expect(of1.html).toContain((registrations.get(A1) ?? 'none').toLowerCase());
  expectNone(of1.main, valuesOf(A1), 'main of 1');
  const first = await open(visitorPage);
  expectNone(first.html, [...valuesOf(A1), ...valuesOf(A2)], 'visitor');
  const of2 = await open(secondPage);
  expectNone(of2.html, valuesOf(A1), 'candidate 2');
  expectNone(of2.main, valuesOf(A2), 'main of 2');
  const again = await open(visitorPage);
  expectNone(again.html, [...valuesOf(A1), ...valuesOf(A2)], 'visitor again');
  expect(again.main).toBe(first.main);
  await visitor.close();
  await second.close();

  // The request log has the public route, and no log line has a value of a candidate. That the
  // portal sends no cookie to the route: TC-R1-97-93 (public-drives.test.ts).
  const logs = (await readLogs()).map((text, index) => text.slice(before[index]?.length ?? 0));
  expect(logs[1]).toContain('/candidate/v1/public/drives');
  const secrets = [A1, A2].flatMap((input) =>
    valuesOf(input).filter((value) => value !== input.mobile.slice(-4)),
  );
  for (const [index, text] of logs.entries()) {
    expectNone(text.toLowerCase(), secrets, `log ${String(index)}`);
  }
});

test('TC-R1-97-40 the limit of 1 address does not stop the home page', async ({
  page,
  request,
  browser,
  drives,
  home,
}) => {
  test.setTimeout(120_000);
  await drives.setClock(C1);
  try {
    // The portal server has 1 good answer.
    await page.goto('/');
    await expect(panels(page).getByRole('heading')).toHaveText(NAMES.wbp_si_2024);
    const start = performance.now();

    // The portal server and this test use the address 127.0.0.1: the same limit.
    let sent = 0;
    let status = 200;
    while (status === 200 && sent < 1001) {
      const answers = await Promise.all(Array.from({ length: 20 }, () => request.get(PUB)));
      for (const answer of answers) await answer.dispose();
      sent += answers.length;
      status = Math.max(...answers.map((answer) => answer.status()));
    }
    expect(status, `${String(sent)} requests`).toBe(429);
    expect((await request.get(PUB)).status()).toBe(429);

    for (let visit = 1; visit <= 3; visit += 1) {
      const context = await browser.newContext({ baseURL: ORIGIN });
      const visitor = await context.newPage();
      const res = await visitor.goto('/');
      expect(res?.status(), String(visit)).toBe(200);
      await expect(panels(visitor).getByRole('heading')).toHaveText(NAMES.wbp_si_2024);
      await context.close();
    }
    expect((await request.get(PUB)).status(), 'the limit is still full').toBe(429);
    expect(performance.now() - start).toBeLessThan(120_000);
  } finally {
    await home.clearLimit();
  }
  expect((await request.get(PUB)).status()).toBe(200);
});
