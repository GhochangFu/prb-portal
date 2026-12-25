// The public page of an advertisement in the browser (R1-103): with no log-in, from the home page,
// with no value of a candidate, and with 404 for a drive that is not published.
import { request as httpRequest } from 'node:http';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT, readDriveFiles, recordDriveConfig } from '@prb/drive-config';
import { t } from '@prb/ui';
import type { Page } from '@playwright/test';
import { logInOnPage } from '../../account/flows';
import { P1 } from '../drives/drives-world';
import { cutTexts } from '../drives/layout-world';
import { readLogs } from '../service-logs';
import { readState } from '../state';
import { A1, A2, type AccountInput, ORIGIN } from '../world';
import { C1, C1U, expect, NAMES, test } from './home-world';

const DRAFT = 'r1103_draft';
const LANGS = [
  ['en', ''],
  ['bn', '/bn'],
] as const;

test('TC-R1-103-29 from the home page to the advertisement with no log-in', async ({
  browser,
  drives,
}) => {
  await drives.setClock(C1);
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({ baseURL: ORIGIN, javaScriptEnabled });
    const page = await context.newPage();
    for (const [lang, base] of LANGS) {
      await page.goto(base === '' ? '/' : base);
      await page.locator('.rb-home-hero article').getByRole('link').click();
      await expect(page).toHaveURL(`${ORIGIN}${base}/drives/wbp_si_2024`);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('main h1')).toHaveCount(1);
      await expect(page.locator('main .rb-home-pill')).toHaveText(t(lang, 'home.open.pill'));
      for (const id of ['ad-dates', 'ad-who', 'ad-fee', 'ad-age', 'ad-rules', 'ad-files']) {
        await expect(page.locator(`main section[aria-labelledby="${id}"]`), id).toBeVisible();
      }
      await expect(
        page.getByRole('navigation').locator('a[aria-current="true"]:visible').first(),
      ).toHaveText(t(lang, 'nav.adverts'));
      if (lang === 'en') {
        await expect(page).toHaveTitle(`${NAMES.wbp_si_2024} – Advertisements – WBPRB`);
      }
      // TC-R1-103-27: the language link goes to the same advertisement in the other language.
      const other = lang === 'en' ? 'bn' : 'en';
      await expect(page.locator(`header a[hreflang="${other}"]`).first()).toHaveAttribute(
        'href',
        `${other === 'bn' ? '/bn' : ''}/drives/wbp_si_2024`,
      );
    }
    await context.close();
  }

  // No text is cut, and no page is wider than the window.
  const page = await browser.newPage({ baseURL: ORIGIN });
  for (const [, base] of LANGS) {
    for (const width of [320, 375, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${base}/drives/wbp_si_2024`);
      const label = `${base} ${String(width)}`;
      expect(await cutTexts(page, 'main :is(h1, h2, p, dt, dd, li, a)'), label).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(width);
    }
  }

  // The values of 1 line are below each other with no space, also when the name has 2 lines.
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/drives/kp_cons_2024');
  // The box of a value can fill its row: measure the text. 1 line of space is more than 20 px.
  const gaps = await page.locator('.rb-ad-wide dd + dd').evaluateAll((values) => {
    const textBox = (element: Element | null): DOMRect => {
      const range = document.createRange();
      if (element !== null) range.selectNodeContents(element);
      return range.getBoundingClientRect();
    };
    return values.map((value) => textBox(value).top - textBox(value.previousElementSibling).bottom);
  });
  expect(gaps.length).toBeGreaterThan(5);
  expect(Math.max(...gaps)).toBeLessThan(12);
  await page.close();
});

/** The status and the body of a path that goes to the server as it is written. */
function rawGet(
  path: string,
): Promise<{ status: number | undefined; location: string | undefined; body: string }> {
  const { hostname, port } = new URL(ORIGIN);
  return new Promise((resolve, reject) => {
    httpRequest({ hostname, port, path }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (part: string) => (body += part));
      res.on('end', () => {
        resolve({ status: res.statusCode, location: res.headers.location, body });
      });
    })
      .on('error', reject)
      .end();
  });
}

test('TC-R1-103-30 a drive that is not published has no page', async ({ page, drives }) => {
  await drives.setClock(C1);
  // A drive that is recorded and not published: a copy of a drive of drives/ with another code.
  const root = await mkdtemp(join(tmpdir(), 'prb-r1-103-'));
  await mkdir(join(root, DRAFT));
  for (const name of ['v1.json', 'v1.candidates.json']) {
    const text = await readFile(join(DEFAULT_DRIVES_ROOT, 'wbp_si_2024', name), 'utf8');
    await writeFile(join(root, DRAFT, name), text.replaceAll('wbp_si_2024', DRAFT));
  }
  await copyFile(join(DEFAULT_DRIVES_ROOT, 'open-points.json'), join(root, 'open-points.json'));
  const files = await readDriveFiles(join(root, DRAFT, 'v1.json'), root);
  await rm(root, { recursive: true });
  if (!files.ok) throw new Error(`no files: ${files.code}`);
  const recorded = await recordDriveConfig({
    files: files.files,
    actor: 'staff-0001',
    reason: 'R1-103 e2e: not published',
    url: readState()?.env.PRB_E2E_MIGRATOR_URL ?? '',
  });
  expect(recorded.ok, JSON.stringify(recorded)).toBe(true);

  for (const [lang, base] of LANGS) {
    const mains = new Set<string>();
    for (const code of ['none', '__proto__', DRAFT, 'WBP_SI_2024', 'a%2Fb', '%00']) {
      const res = await page.goto(`${base}/drives/${code}`);
      expect(res?.status(), code).toBe(404);
      await expect(page.locator('main h1')).toHaveText(t(lang, 'error.notFoundTitle'));
      mains.add(await page.locator('main').innerText());
    }
    // The page of a draft is the page of a code that does not exist.
    expect(mains.size).toBe(1);
    // The server reads this path as its parent folder: the home page (or a redirect), not a drive.
    const parent = await rawGet(`${base}/drives/%2e%2e`);
    if (parent.status === 308) expect(parent.location).toMatch(/^\/(bn)?$/);
    else expect(parent.status).toBe(200);
    expect(parent.body).not.toContain('rb-ad');
  }
});

test('TC-R1-103-31 no candidate value in the public page', async ({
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
  const valuesOf = (input: AccountInput): string[] =>
    [
      input.name,
      input.mobile,
      input.email,
      input.dateOfBirth,
      registrations.get(input) ?? 'no registration number',
    ].map((value) => value.toLowerCase());
  const open = async (shown: Page): Promise<{ html: string; main: string }> => {
    const res = await shown.goto('/drives/wbp_si_2024');
    expect(res?.status()).toBe(200);
    expect(res?.headers()['cache-control']).toContain('no-store');
    const html = `${(await res?.text()) ?? ''}${await shown.content()}`;
    return {
      html: html.toLowerCase(),
      main: (await shown.locator('main').innerHTML()).toLowerCase(),
    };
  };
  const visitor = await browser.newContext({ baseURL: ORIGIN });
  const second = await browser.newContext({ baseURL: ORIGIN });
  try {
    const visitorPage = await visitor.newPage();
    const secondPage = await second.newPage();
    await world.logIn(page, A1);
    await world.logIn(secondPage, A2);
    const of1 = await open(page);
    // The header of a session has the registration number: the check below can find a value.
    expect(of1.html).toContain((registrations.get(A1) ?? 'none').toLowerCase());
    const of2 = await open(secondPage);
    const ofVisitor = await open(visitorPage);
    for (const value of valuesOf(A1)) {
      expect(of1.main).not.toContain(value);
      expect(of2.html).not.toContain(value);
    }
    for (const value of valuesOf(A2)) expect(of2.main).not.toContain(value);
    for (const value of [...valuesOf(A1), ...valuesOf(A2)]) {
      expect(ofVisitor.html).not.toContain(value);
    }
  } finally {
    await visitor.close();
    await second.close();
  }
  const logs = (await readLogs()).map((text, index) => text.slice(before[index]?.length ?? 0));
  expect(logs[1]).toContain('/candidate/v1/public/advertisements');
  for (const text of logs) {
    for (const value of [...valuesOf(A1), ...valuesOf(A2)]) {
      expect(text.toLowerCase()).not.toContain(value);
    }
  }
});

test('TC-R1-103-34 log in to apply for this drive', async ({ page, browser, drives }) => {
  await drives.setClock(C1);
  const candidate = await drives.cand(page, P1);
  const context = await browser.newContext({ baseURL: ORIGIN });
  try {
    const visitor = await context.newPage();
    await visitor.goto('/drives/wbp_si_2024');
    await visitor.getByRole('main').getByRole('link', { name: 'Log in to apply' }).click();
    await logInOnPage(visitor, candidate.mobile, candidate.password);
    await expect(visitor).toHaveURL(`${ORIGIN}/drives/wbp_si_2024/apply`);
    await expect(visitor.locator('main')).toContainText(NAMES.wbp_si_2024);

    // A candidate has 1 action, and an advertisement that is not open has none.
    await visitor.goto('/drives/wbp_si_2024');
    const actions = visitor.locator('main .rb-home-hero-actions a');
    await expect(actions).toHaveCount(1);
    await expect(actions).toHaveAttribute('href', '/drives/wbp_si_2024/apply');
    await drives.setClock(C1U);
    await visitor.reload();
    await expect(visitor.locator('main .rb-home-pill')).toHaveText('Opens soon');
    await expect(actions).toHaveCount(0);
  } finally {
    await context.close();
  }
});
