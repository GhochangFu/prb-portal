// The access to the condensed inner pages (R1-97 Task C8, TC-R1-97-75; design 16): with no session
// each page goes to the log-in page with the present returnTo, and a second candidate never sees a
// value of the first one, also not in the script data of the page. No cache keeps an answer. The
// accounts and the application are synthetic.
import type { BrowserContext } from '@playwright/test';
import { readLogs } from '../service-logs';
import { W } from '../drives/layout-world';
import { submitted } from '../drives/submit-world';
import { APP } from '../drives/apply-world';
import { T1, expect, test } from '../drives/upload-world';
import { A2, ADDR1, ORIGIN } from '../world';

const PROFILE = ['', '?edit=personal', '?edit=address', '?edit=education', '?edit=languages'];
const STEPS = ['personal', 'service', 'education', 'uploads', 'preview', 'submitted', 'edit'];

/** Each page of package C, and the path of its returnTo. */
const PAGES: readonly (readonly [string, string])[] = [
  ...[...PROFILE, '?edit=aadhaar'].map((query) => [`/profile${query}`, '/profile'] as const),
  ['/drives', '/drives'],
  [W, W],
  ...STEPS.map((step) => [`${W}?section=${step}`, W] as const),
  ['/applications', '/applications'],
];

/** The values of the first candidate and of the application. */
const VALUES = [
  'ANANYA MONDAL',
  'SUBRATA MONDAL',
  'MITA MONDAL',
  '1995-06-15',
  '15 June 1995',
  ADDR1.line,
  ADDR1.railwayStation,
  'WC24000001',
];

test('TC-R1-97-75 access: no session, another candidate, no cache', async ({
  page,
  browser,
  world,
  drives,
  apply,
  upload,
}) => {
  test.setTimeout(120_000);
  await drives.setClock(T1);
  const first = await submitted(page, drives, apply, upload);
  const values = [...VALUES, first.mobile, first.email];
  await world.seedAccount(A2);
  const contexts: BrowserContext[] = [];
  const open = async (): Promise<BrowserContext> => {
    const context = await browser.newContext({ baseURL: ORIGIN });
    contexts.push(context);
    return context;
  };
  try {
    const visitor = await open();
    const second = await open();
    await world.logIn(await second.newPage(), A2);
    const before = await readLogs();
    for (const prefix of ['', '/bn']) {
      for (const [path, back] of PAGES) {
        const label = `${prefix}${path}`;
        const none = await visitor.request.get(label, { maxRedirects: 0 });
        expect(none.status(), label).toBe(307);
        const target = `${prefix}/log-in?returnTo=${encodeURIComponent(prefix + back)}`;
        expect(none.headers().location, label).toBe(target);
        expect(none.headers()['cache-control'], label).toContain('no-store');

        const other = await second.request.get(label);
        expect(other.status(), label).toBe(200);
        expect(other.url(), label).toContain(`${ORIGIN}${prefix}${back}`);
        expect(other.headers()['cache-control'], label).toContain('no-store');
        const texts = [await none.text(), await other.text()];
        for (const value of values) {
          for (const text of texts) expect.soft(text.includes(value), label).toBe(false);
        }
        expect(texts[1], label).toContain(A2.name);
      }
    }
    // The same check finds the values on the pages of the first candidate.
    for (const path of ['/profile', `${W}?section=submitted`]) {
      const own = await page.request.get(path);
      expect(own.headers()['cache-control'], path).toContain('no-store');
      const text = await own.text();
      for (const value of ['ANANYA MONDAL', 'SUBRATA MONDAL', ADDR1.line])
        expect(text, path).toContain(value);
    }
    expect(await (await page.request.get(`${W}?section=submitted`)).text()).toContain('WC24000001');
    // The route of the application gives the second candidate no application.
    const answer = await second.request.get(APP('wbp_cons_2024'));
    expect(answer.status()).toBe(404);
    // No value is in a line of the logs.
    const logs = (await readLogs()).map((text, index) => text.slice(before[index]?.length ?? 0));
    for (const [index, text] of logs.entries())
      for (const value of values)
        expect.soft(text.includes(value), `log ${String(index)}`).toBe(false);
  } finally {
    for (const context of contexts) await context.close();
  }
});
