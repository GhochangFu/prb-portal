// R1-104: the help page, the policies and the sitemap of the production server.
import { readFileSync } from 'node:fs';
import { type APIRequestContext, expect, test } from '@playwright/test';
import { axeViolations, BASE_URL, setDisplayCookies, THEMES, V1280, V375 } from './helpers';
import { startNext } from './next-process';
import { expectGoodLayout } from './text-page-checks';

const GATED = [
  '/about',
  '/policies/website',
  '/policies/privacy',
  '/policies/terms',
  '/policies/hyperlink',
  '/policies/copyright',
  '/policies/accessibility',
];
const ANCHORS = ['how', 'faq', 'query', 'feedback', 'information'];
const PAGES = ['/help', '/bn/help', '/sitemap', '/bn/sitemap'];
const NOT_FOUND = { en: 'Page not found', bn: 'পাতাটি পাওয়া যায়নি' };
const BENGALI = /[\u0980-\u09ff]/;

/** Each sentence of a text file (the parts with no contact detail and no quote mark). */
function sentencesOf(name: string): string[] {
  const strings = (value: unknown): string[] => {
    if (typeof value === 'string') return [value];
    if (typeof value !== 'object' || value === null) return [];
    return Object.values(value).flatMap(strings);
  };
  const file = new URL(`../content/texts/${name}.json`, import.meta.url);
  return strings(JSON.parse(readFileSync(file, 'utf8')))
    .flatMap((text) => text.split(/[.{}[\]"'&]/))
    .map((part) => part.trim())
    .filter((part) => part.length > 25);
}

async function statusOf(request: APIRequestContext, path: string): Promise<number> {
  return (await request.get(path)).status();
}

test('TC-R1-104-01 the help page and the sitemap show in 2 languages', async ({ page }) => {
  const titles = new Set<string>();
  for (const path of PAGES) {
    const answer = await page.goto(path);
    expect(answer?.status(), path).toBe(200);
    const lang = path.startsWith('/bn/') ? 'bn' : 'en';
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
    titles.add(await page.title());
  }
  expect(titles.size).toBe(PAGES.length);
});

test('TC-R1-104-02 a draft gives 404 and none of its text', async ({ request }) => {
  for (const gated of GATED) {
    const sentences = sentencesOf(gated.split('/').at(-1) ?? '');
    expect(sentences.length, gated).toBeGreaterThan(1);
    for (const path of [gated, `/bn${gated}`]) {
      const answer = await request.get(path);
      expect(answer.status(), path).toBe(404);
      const html = await answer.text();
      expect(html).toContain(path.startsWith('/bn/') ? NOT_FOUND.bn : NOT_FOUND.en);
      for (const sentence of sentences) expect(html, path).not.toContain(sentence);
    }
  }
});

test('TC-R1-104-05 an unknown path gives 404 with no technical detail', async ({ request }) => {
  for (const path of [
    '/policies',
    '/policies/',
    '/policies/unknown',
    '/policies/Privacy',
    '/policies/__proto__',
    '/policies/constructor',
    '/policies/%2e%2e%2fhelp',
    '/policies/privacy/x',
    '/help/x',
  ]) {
    for (const full of [path, `/bn${path}`]) {
      const answer = await request.get(full);
      expect(answer.status(), full).toBe(404);
      expect(await answer.text(), full).not.toMatch(/node_modules|\/home\/|\.tsx?:\d|at \w+ \(/);
    }
  }
});

test('TC-R1-104-06 there is no refund page', async ({ request }) => {
  expect(await statusOf(request, '/policies/refund')).toBe(404);
  expect(await statusOf(request, '/bn/policies/refund')).toBe(404);
});

test('TC-R1-104-11 the Bengali help page shows the English text and says so', async ({ page }) => {
  await page.goto('/bn/help');
  const text = page.locator('main .rb-text-body[lang="en"]');
  await expect(text).toContainText('Contact us');
  const line = page.locator('main .rb-notice');
  await expect(line).toHaveCount(1);
  await expect(line).toHaveText(BENGALI);
  await expect(page.locator('h1')).toHaveText(BENGALI);
  for (const id of ANCHORS) await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
});

test('TC-R1-104-15 each link of the public pages has a page and an anchor', async ({ page }) => {
  test.setTimeout(120_000);
  const links = new Set<string>();
  for (const path of [
    '/',
    '/help',
    '/sitemap',
    '/sign-up',
    '/log-in',
    '/reset-password',
    '/contact-request',
    '/no-such-page',
  ]) {
    for (const full of [path, path === '/' ? '/bn' : `/bn${path}`]) {
      await page.goto(full);
      const found = await page
        .locator('a[href]')
        .evaluateAll((all) =>
          (all as HTMLAnchorElement[])
            .filter((link) => link.origin === location.origin)
            .map((link) => link.pathname + link.search + link.hash),
        );
      expect(found.length, full).toBeGreaterThan(0);
      // The language links of the "Page not found" page go to the same missing page.
      for (const link of found) if (!link.includes('/no-such-page')) links.add(link);
    }
  }
  expect([...links]).toContain('/help');
  expect([...links].filter((link) => link.includes('refund'))).toEqual([]);
  const bodies = new Map<string, string>();
  for (const link of links) {
    const [path = '', id] = link.split('#');
    if (!bodies.has(path)) {
      const answer = await page.request.get(path);
      expect(answer.status(), path).toBeLessThan(400);
      bodies.set(path, await answer.text());
    }
    if (id !== undefined && id !== '') {
      const html = bodies.get(path) ?? '';
      expect(html.split(` id="${id}"`).length - 1, link).toBe(1);
    }
  }
});

test('TC-R1-104-18 the production server does not start with the setting for drafts', async () => {
  test.setTimeout(90_000);
  const settings = { CANDIDATE_API_URL: 'http://other-value.example.test' };
  for (const [value, message] of [
    ['1', 'PORTAL_SHOW_DRAFTS must be 0 or not set in production'],
    ['yes', 'PORTAL_SHOW_DRAFTS must be 0 or 1'],
  ] as const) {
    const server = startNext('start', 3112, { ...settings, PORTAL_SHOW_DRAFTS: value });
    try {
      await expect
        .poll(
          async () => {
            expect(await server.health()).not.toBe(200);
            return server.exitCode();
          },
          { timeout: 30_000 },
        )
        .not.toBeNull();
      expect(server.exitCode()).not.toBe(0);
      expect(server.log()).toContain(message);
      expect(server.log()).not.toContain('other-value');
    } finally {
      await server.stop();
    }
  }
  const server = startNext('start', 3112, { ...settings, PORTAL_SHOW_DRAFTS: '0' });
  try {
    await expect.poll(server.health, { timeout: 30_000 }).toBe(200);
  } finally {
    await server.stop();
  }
});

test('TC-R1-104-51 the help page has the times of the settings of the server', async ({
  request,
}) => {
  test.setTimeout(90_000);
  const wrong = startNext('start', 3112, {
    CANDIDATE_API_URL: 'http://other-value.example.test',
    SESSION_IDLE_SECONDS: '299',
  });
  try {
    await expect.poll(wrong.exitCode, { timeout: 30_000 }).not.toBeNull();
    expect(wrong.exitCode()).not.toBe(0);
    expect(wrong.log()).toContain('SESSION_IDLE_SECONDS must be a whole number from 300 to 7200');
    expect(wrong.log()).not.toContain('other-value');
  } finally {
    await wrong.stop();
  }
  // The build has the default values. The server reads the settings at each request.
  const server = startNext('start', 3112, {
    OTP_TTL_SECONDS: '900',
    OTP_RECIPIENT_LIMIT: '7',
    OTP_RECIPIENT_DAY_LIMIT: '21',
    SESSION_IDLE_SECONDS: '5400',
    PORTAL_BENGALI: '1',
  });
  try {
    await expect.poll(server.health, { timeout: 30_000 }).toBe(200);
    for (const path of ['/help', '/bn/help']) {
      const html = await (await request.get(`${server.origin}${path}`)).text();
      expect(html, path).toContain('15 minutes');
      expect(html, path).toContain('7 codes');
      // TC-R1-122-18
      expect(html, path).toContain('21 codes');
      expect(html, path).toContain('1 hour 30 minutes');
      // The names of the settings and of the values stay on the server.
      expect(html, path).not.toMatch(/OTP_TTL|SESSION_IDLE|otpTtlSeconds|codeLife/);
    }
  } finally {
    await server.stop();
  }
});

test('TC-R1-104-37 each anchor shows its section', async ({ page }) => {
  for (const path of ['/help', '/bn/help']) {
    for (const id of ANCHORS) {
      await page.goto('about:blank');
      await page.goto(`${path}#${id}`);
      const heading = page.locator(`[id="${id}"]`);
      await expect(heading).toHaveCount(1);
      await expect(heading).toBeInViewport({ ratio: 1 });
      // The element at the middle of the heading is the heading: nothing is over it.
      expect(
        await heading.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const top = document.elementFromPoint(box.left + 4, box.top + box.height / 2);
          return element === top;
        }),
        `${path}#${id}`,
      ).toBe(true);
      const section = page.locator('section', { has: heading });
      expect(((await section.textContent()) ?? '').length).toBeGreaterThan(50);
    }
  }
});

test('TC-R1-104-39 the pages work with no JavaScript and set no cookie', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: V1280 });
  const page = await context.newPage();
  for (const path of PAGES) {
    const answer = await page.goto(`${BASE_URL}${path}`);
    expect(answer?.status(), path).toBe(200);
    expect(await answer?.headerValue('set-cookie'), path).toBeNull();
    expect(await answer?.headerValue('cache-control'), path).toContain('no-store');
    await expect(page.locator('[style]')).toHaveCount(0);
  }
  await page.goto(`${BASE_URL}/help`);
  await expect(page.locator('main')).toContainText('Never send your password or an OTP');
  const list = page.locator('main nav a');
  await expect(list).toHaveCount(ANCHORS.length);
  await list.last().click();
  await expect(page).toHaveURL(/#faq$/);
  await expect(page.locator('#faq')).toBeInViewport();
  await page.locator('summary').first().click();
  await expect(page.locator('details').first().locator('p')).toBeVisible();
  expect(await context.cookies()).toEqual([]);
  await context.close();
});

for (const path of PAGES) {
  test(`TC-R1-104-43 ${path} in each theme, width and text size`, async ({ browser }) => {
    test.setTimeout(120_000);
    for (const theme of THEMES) {
      const context = await browser.newContext({ viewport: V375 });
      await setDisplayCookies(context, { theme });
      const page = await context.newPage();
      for (const width of [375, 1366]) {
        await page.setViewportSize({ width, height: 800 });
        expect((await page.goto(`${BASE_URL}${path}`))?.status()).toBe(200);
        for (const summary of await page.locator('summary').all()) await summary.click();
        expect(await axeViolations(page), `${theme} ${String(width)}`).toEqual([]);
      }
      await context.close();
    }
    for (const size of ['90', '100', '120'] as const) {
      const context = await browser.newContext({ viewport: V375 });
      await setDisplayCookies(context, { size });
      const page = await context.newPage();
      expect((await page.goto(`${BASE_URL}${path}`))?.status()).toBe(200);
      for (const summary of await page.locator('summary').all()) await summary.click();
      for (const width of [320, 375, 768, 1024, 1366]) {
        await page.setViewportSize({ width, height: 800 });
        await expectGoodLayout(page, width, `${path} ${size} ${String(width)}`);
      }
      await context.close();
    }
  });

  test(`TC-R1-104-43 ${path} with the keyboard`, async ({ page }) => {
    await page.setViewportSize(V375);
    await page.goto(path);
    // The links of the page and of the footer, in the order of the page.
    const order = page.locator(':is(main, footer) :is(a, summary)');
    const count = await order.count();
    expect(count).toBeGreaterThan(5);
    // The last control before the main content.
    await page.locator('header :is(a, button):visible').last().focus();
    await page.keyboard.press('Tab');
    for (let index = 0; index < count; index += 1) {
      const control = order.nth(index);
      await expect(control).toBeFocused();
      const ring = await control.evaluate((element) => {
        const style = getComputedStyle(element);
        return style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth);
      });
      expect(ring, `${path} ${String(index)}`).toBeGreaterThanOrEqual(2);
      await page.keyboard.press('Tab');
    }
  });
}
