// The sizes and the reflow of the portal in the orange and navy look (R1-96): 38 px on a desktop,
// 44 px on a phone, no horizontal scroll and no cut text on the pages that the lead brief names.
import { findReflowProblems } from '@prb/ui/testing';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { setDisplayCookies } from '../../helpers';
import { langPath } from '../layout-a/world-a';
import type { World } from '../world';
import { ORIGIN } from '../world';
import { cutTexts } from './layout-world';
import { eachLookPage, type LookPage } from './orange-navy-pages';
import { CONF, PREVIEW, draftD4, submitByRequest } from './submit-world';
import { T1, expect, test } from '../applications/applications-world';

type SubmitFixtures = Pick<
  Parameters<Parameters<typeof test>[2]>[0],
  'page' | 'drives' | 'apply' | 'upload' | 'apps'
>;

const SIZES = ['90', '100', '120'] as const;
// The head of the documents table is hidden (1 x 1 px) on a phone, as before R1-96: no `thead th`.
const CUT = 'h1, h2, h3, label, legend, dt, tbody th, .rb-btn, .rb-badge, .rb-hint, nav a';
// These pages have headings with a line that is shorter than the letters of the font (as before
// R1-96). They show in full, but `cutTexts` counts them: the reflow check covers their width.
const TEXTS = CUT.replace('h1, h2, h3, ', '');

interface Measured {
  name: string;
  kind: 'button' | 'compact' | 'field' | 'choice' | 'area' | 'other';
  width: number;
  height: number;
  top: number;
  fontSize: number;
  datePart: boolean;
}

/** Each visible control of the page (the header too), except the OTP boxes and text links. */
async function measure(page: Page): Promise<Measured[]> {
  return page.evaluate(() => {
    const out: Measured[] = [];
    const list = document.querySelectorAll<HTMLElement>(
      'button, a.rb-btn, input, select, textarea, .rb-bar a, .rb-choice',
    );
    for (const element of list) {
      const box = element.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1 || element.closest('.rb-otp') !== null) continue;
      if (element.closest('.rb-choice') !== null && !element.matches('.rb-choice')) continue;
      if (element.matches('input[type="file"], .rb-brand, .rb-brand *')) continue;
      const compact = element.matches('.rb-btn-sm, .rb-btn-compact');
      const kind = element.matches('.rb-choice')
        ? 'choice'
        : element.matches('textarea')
          ? 'area'
          : element.matches('input, select')
            ? 'field'
            : element.matches('main .rb-btn')
              ? compact
                ? 'compact'
                : 'button'
              : 'other';
      out.push({
        name: `${element.tagName.toLowerCase()} ${element.id || element.textContent.trim().slice(0, 40)}`,
        kind,
        width: box.width,
        height: box.height,
        top: box.top + window.scrollY,
        fontSize: parseFloat(getComputedStyle(element).fontSize),
        datePart: element.closest('.rb-dob') !== null,
      });
    }
    return out;
  });
}

/** How far a choice row goes out of the content of its upload card, in px (0: it is inside). */
async function rowsOutside(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.rb-upload-card .rb-choice'), (row) => {
      const card = row.closest('.rb-upload-card') as HTMLElement;
      const style = getComputedStyle(card);
      const outer = card.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      const left = outer.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
      const right =
        outer.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
      return Math.round(Math.max(0, left - box.left, box.right - right));
    }),
  );
}

async function openPage(
  context: BrowserContext,
  world: World,
  item: LookPage,
): Promise<{ page: Page; load: (lang: 'en' | 'bn', size: string) => Promise<void> }> {
  const page = await context.newPage();
  if (item.input !== undefined) await world.logIn(page, item.input);
  const load = async (lang: 'en' | 'bn', size: string): Promise<void> => {
    await setDisplayCookies(context, { size: size as '90' | '100' | '120' }, ORIGIN);
    await page.goto(langPath(item.path, lang));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
    await item.ready?.(page);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
  };
  return { page, load };
}

async function inContext(browser: Browser, run: (context: BrowserContext) => Promise<void>) {
  const context = await browser.newContext({ baseURL: ORIGIN });
  try {
    await run(context);
  } finally {
    await context.close();
  }
}

/** The heights of TC-R1-96-30 (desktop) and the targets of TC-R1-96-31 (phone) of 1 page. */
async function checkSizes(browser: Browser, world: World, item: LookPage): Promise<void> {
  await inContext(browser, async (context) => {
    const { page: shown, load } = await openPage(context, world, item);
    for (const size of SIZES) {
      await load('en', size);
      for (const width of size === '100' ? [1366, 768] : []) {
        await shown.setViewportSize({ width, height: 768 });
        const where = `${item.name} ${String(width)}`;
        const all = await measure(shown);
        for (const one of all) {
          const label = `${where} ${one.name}`;
          if (one.kind === 'button' || one.kind === 'field')
            expect.soft(one.height, label).toBeCloseTo(38, 0);
          if (one.kind === 'area' || one.kind === 'choice')
            expect.soft(one.height, label).toBeGreaterThanOrEqual(37.5);
          if (one.kind === 'compact') expect.soft(one.height, label).toBeGreaterThanOrEqual(31.5);
          expect.soft(Math.min(one.width, one.height), label).toBeGreaterThanOrEqual(24);
        }
        const fields = all.filter((one) => one.kind === 'field' && !one.datePart);
        for (const a of fields)
          for (const b of fields)
            if (Math.abs(a.top - b.top) < 12)
              expect.soft(a.top, `${where} ${a.name} / ${b.name}`).toBeCloseTo(b.top, 0);
      }
      for (const width of [375, 767]) {
        await shown.setViewportSize({ width, height: 812 });
        const menu = shown.locator('.rb-bar button[aria-expanded="false"]');
        if ((await menu.count()) === 1) await menu.click();
        const outside = (await rowsOutside(shown)).filter((px) => px > 0);
        expect.soft(outside, `${item.name} ${String(width)} rows of the upload cards`).toEqual([]);
        for (const one of await measure(shown)) {
          const label = `${item.name} ${String(width)} ${size} ${one.name}`;
          expect.soft(one.height, `${label} height`).toBeGreaterThanOrEqual(43.9);
          if (!one.datePart) expect.soft(one.width, `${label} width`).toBeGreaterThanOrEqual(43.9);
          if (size === '100' && one.kind === 'field')
            expect.soft(one.fontSize, `${label} font`).toBeGreaterThanOrEqual(16);
        }
      }
    }
  });
}

/** The reflow of TC-R1-96-40 of 1 page. */
async function checkReflow(
  browser: Browser,
  world: World,
  item: LookPage,
  selector = CUT,
): Promise<void> {
  await inContext(browser, async (context) => {
    const { page: shown, load } = await openPage(context, world, item);
    for (const lang of ['en', 'bn'] as const)
      for (const size of SIZES) {
        await load(lang, size);
        for (const width of [320, 375, 768, 1024, 1366]) {
          await shown.setViewportSize({ width, height: 768 });
          const where = `${item.name} ${lang} ${size} ${String(width)}`;
          expect
            .soft(await shown.evaluate(findReflowProblems, width), `${where} reflow`)
            .toEqual([]);
          expect.soft(await cutTexts(shown, selector), `${where} cut`).toEqual([]);
        }
      }
  });
}

/** The pages with a draft that is complete, and with the submitted application. */
async function eachSubmitPage(
  { page, drives, apply, upload, apps }: SubmitFixtures,
  visit: (item: LookPage) => Promise<void>,
): Promise<void> {
  await drives.setClock(T1);
  const input = await draftD4(page, drives, apply, upload);
  await visit({ name: 'applications, none', path: '/applications', input });
  await visit({ name: 'preview', path: PREVIEW, input });
  await submitByRequest(page);
  // A draft, a submitted application and an application with the fee paid.
  await apps.seedRows(await apps.accountId(input.mobile));
  await visit({
    name: 'applications',
    path: '/applications',
    input,
    ready: (shown) => expect(shown.locator('main article')).toHaveCount(3),
  });
  await visit({ name: 'submitted', path: CONF, input });
}

test.describe('the sizes of the orange and navy look', () => {
  test('TC-R1-96-30 TC-R1-96-31 controls are 38 px on a desktop and 44 px on a phone', async ({
    page,
    browser,
    world,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(300_000);
    await eachLookPage({ page, world, drives, apply, upload }, async (item) => {
      await checkSizes(browser, world, item);
    });
  });

  test('TC-R1-96-40 no scroll to the side and no cut text in English and Bengali', async ({
    page,
    browser,
    world,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(420_000);
    await eachLookPage({ page, world, drives, apply, upload }, async (item) => {
      await checkReflow(browser, world, item);
    });
  });

  test('TC-R1-96-30 TC-R1-96-31 the application list, the preview and the submitted page', async ({
    page,
    browser,
    world,
    drives,
    apply,
    upload,
    apps,
  }) => {
    test.setTimeout(420_000);
    await eachSubmitPage({ page, drives, apply, upload, apps }, (item) =>
      checkSizes(browser, world, item),
    );
  });

  test('TC-R1-96-40 the application list, the preview and the submitted page', async ({
    page,
    browser,
    world,
    drives,
    apply,
    upload,
    apps,
  }) => {
    test.setTimeout(420_000);
    await eachSubmitPage({ page, drives, apply, upload, apps }, (item) =>
      checkReflow(browser, world, item, TEXTS),
    );
  });
});
