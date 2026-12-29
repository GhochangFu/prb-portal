// The Advertisements list in layout A (R1-62, revamp §6.5): 1 card of the full width for
// each drive (R1-97, owner answer Q13 a; 2 columns before), the facts of a card, the compact sizes, the overall eligibility badge, and the sizes of the profile screen in layout A
// (TC-R1-62-30, changed by R1-78). Project `profile` (needs the services).
import { readFile } from 'node:fs/promises';
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { setDisplayCookies, V1024, V1280, V390, V767, V768 } from '../../helpers';
import { NAME_BN } from '../drives/layout-world';
import { P1, P2, T1, T3, expect, test } from '../drives/drives-world';
import { readPageSizes, type PageSizes } from '../drives/sizes';
import { ORIGIN } from '../world';
import {
  CARDS,
  type Box,
  boxOf,
  columnsOf,
  contentBoxOf,
  cutTexts,
  loaded,
  smallTargets,
} from './screens-world';

const SIZES = new URL('../baseline/r1-59-sizes.json', import.meta.url);

/** The texts of a card that must not be cut (TC-R1-62-02). */
const CARD_TEXTS = 'article h2, article .rb-badge, article a, article .rb-id, article .rb-deadline';

function cards(page: Page): Locator {
  return page.locator('main article');
}

function grid(page: Page): Locator {
  return page.locator('main .rb-drive-grid');
}

function near(actual: number, expected: number, label: string, tolerance = 1): void {
  expect(
    Math.abs(actual - expected),
    `${label}: ${String(actual)} / ${String(expected)}`,
  ).toBeLessThanOrEqual(tolerance);
}

/** The inner box is inside the outer box (0.5 px). */
function inside(inner: Box, outer: Box, label: string): void {
  expect(inner.left, `${label} left`).toBeGreaterThanOrEqual(outer.left - 0.5);
  expect(inner.right, `${label} right`).toBeLessThanOrEqual(outer.right + 0.5);
  expect(inner.top, `${label} top`).toBeGreaterThanOrEqual(outer.top - 0.5);
  expect(inner.bottom, `${label} bottom`).toBeLessThanOrEqual(outer.bottom + 0.5);
}

/** 2 boxes do not overlap (0.5 px). */
function apart(a: Box, b: Box): boolean {
  return (
    a.bottom <= b.top + 0.5 ||
    b.bottom <= a.top + 0.5 ||
    a.right <= b.left + 0.5 ||
    b.right <= a.left + 0.5
  );
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await loaded(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function scrollWidth(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

async function styleOf(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

/** At each width: 1 column, each card as wide as the content box of main. */
async function oneColumn(page: Page, label: string): Promise<void> {
  await expect(cards(page)).toHaveCount(3);
  expect(await columnsOf(grid(page)), label).toBe(1);
  const content = await contentBoxOf(page.locator('main'));
  let top = -Infinity;
  for (const index of [0, 1, 2]) {
    const box = await boxOf(cards(page).nth(index));
    near(box.width, content.width, `${label} card ${String(index + 1)} width`);
    expect(box.top, `${label} card ${String(index + 1)} top`).toBeGreaterThan(top);
    top = box.top;
  }
}

test.describe('the Advertisements list in layout A', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
  });

  test('TC-R1-62-30 the profile screen has the layout-A sizes', async ({ page, drives }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, P1);
    await page.goto('/profile');
    await page.getByRole('link', { name: 'Edit personal details', exact: true }).click();
    await expect(page).toHaveURL(/\?edit=personal#personal$/);
    await expect(page.locator('main form')).toBeVisible();
    const father = page.getByLabel("Father's name");
    await expect(father).toBeVisible();
    const sizes: PageSizes = await page.evaluate(readPageSizes);
    const baseline = JSON.parse(await readFile(SIZES, 'utf8')) as { profile: PageSizes };
    expect(sizes).toEqual(baseline.profile);
    // TC-R1-78-54 (R1-78): the profile is in layout A (old: count 0, 48 px). R1-93: 10 with the field
    // grid of the state of permanent residence.
    await expect(page.locator('.rb-compact')).toHaveCount(10);
    expect(await father.evaluate((element) => element.getBoundingClientRect().height)).toBe(38);
  });

  test('TC-R1-62-01 TC-R1-97-76 1 card of the full width for each drive at 1280 px', async ({
    page,
    drives,
  }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, P1);
    await open(page, '/drives');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Advertisements');
    await expect(cards(page)).toHaveCount(3);
    await expect(cards(page).locator('h2')).toHaveText(CARDS.map((card) => card.name));

    await oneColumn(page, '1280 px');

    for (const [index, data] of CARDS.entries()) {
      const label = `card ${String(index + 1)}`;
      const card = cards(page).nth(index);
      const box = await boxOf(card);
      inside(await boxOf(card.locator('h2')), box, `${label} h2`);
      const id = card.locator('.rb-id');
      await expect(id, label).toHaveText(data.number);
      inside(await boxOf(id), box, `${label} number`);
      const badge = card.locator('.rb-badge');
      await expect(badge, label).toHaveCount(1);
      await expect(badge, label).toHaveText('You can apply');
      inside(await boxOf(badge), box, `${label} badge`);
      const start = card.getByRole('link', { name: /^Start application/ });
      await expect(start, label).toHaveCount(1);
      await expect(start, label).toHaveAccessibleName(new RegExp(`${escape(data.name)}$`));
      inside(await boxOf(start), box, `${label} start`);
      expect(
        await card.evaluate((element) => element.matches('.rb-portal .rb-compact')),
        label,
      ).toBe(true);
    }
    await expect(cards(page).nth(1)).toContainText('Fee for your category: ₹170');
    await expect(cards(page).nth(0).locator('.rb-deadline')).toHaveText(
      'Last date to apply and pay: 29 March 2024, 11:59 pm',
    );
    expect(await scrollWidth(page)).toBe(1280);
  });

  test('TC-R1-62-02 TC-R1-97-76 1 column on a phone; the boundary 767 and 768 px', async ({
    page,
    drives,
  }) => {
    await drives.cand(page, P1);
    await page.setViewportSize(V768);
    await open(page, '/drives');
    await oneColumn(page, '768 px');

    await page.setViewportSize(V767);
    await open(page, '/drives');
    await oneColumn(page, '767 px');

    await page.setViewportSize(V390);
    await open(page, '/drives');
    await oneColumn(page, '390 px');
    for (const index of [0, 1, 2]) {
      const label = `card ${String(index + 1)}`;
      const card = cards(page).nth(index);
      const start = card.getByRole('link', { name: /^Start application/ });
      const box = await boxOf(start);
      expect(box.width, `${label} start width`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${label} start height`).toBeGreaterThanOrEqual(44);
      const foot = await contentBoxOf(card.locator('.rb-card-foot'));
      near(box.width, foot.width, `${label} start as wide as the foot`);
    }
    expect(await scrollWidth(page)).toBe(390);
    expect(await cutTexts(page, CARD_TEXTS)).toEqual([]);
  });

  test('TC-R1-62-04 compact sizes on /drives', async ({ page, drives }) => {
    await drives.cand(page, P1);
    const cases = [
      { path: '/drives', viewport: V1280, size: '14px' },
      { path: '/drives', viewport: V390, size: '16px' },
      { path: '/bn/drives', viewport: V1280, size: '15px' },
      { path: '/bn/drives', viewport: V390, size: '17px' },
    ] as const;
    for (const { path, viewport, size } of cases) {
      const label = `${path} ${String(viewport.width)} px`;
      await page.setViewportSize(viewport);
      await open(page, path);
      const card = cards(page).nth(1);
      expect(await styleOf(card, 'font-size'), label).toBe(size);
      if (path !== '/drives') continue;
      const body = card.locator('.rb-card-body');
      if (viewport === V1280) {
        for (const side of ['top', 'right', 'bottom', 'left']) {
          const pad = parseFloat(await styleOf(body, `padding-${side}`));
          expect(pad, `${label} padding-${side}`).toBeGreaterThanOrEqual(12);
          expect(pad, `${label} padding-${side}`).toBeLessThanOrEqual(16);
        }
        const h2 = parseFloat(await styleOf(card.locator('h2'), 'font-size'));
        const h1 = parseFloat(await styleOf(page.locator('main h1'), 'font-size'));
        expect(h2, `${label} h2 < h1`).toBeLessThan(h1);
        expect(await smallTargets(page, 24), label).toEqual([]);
      } else {
        expect(await styleOf(body, 'padding-left'), label).toBe('12px');
      }
    }
  });

  test('TC-R1-62-05 TC-R1-97-76 a candidate who cannot apply', async ({ page, drives }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, P2);
    await open(page, '/drives');
    await expect(cards(page)).toHaveCount(3);
    expect(await columnsOf(grid(page))).toBe(1);
    for (const card of await cards(page).all()) {
      await expect(card.locator('.rb-badge')).toHaveText('You cannot apply');
      await expect(
        card.getByText('You cannot apply to this advertisement.', { exact: true }),
      ).toBeVisible();
      await expect(card.getByRole('link', { name: 'Edit profile' })).toHaveAttribute(
        'href',
        '/profile',
      );
      const row = card
        .locator('.rb-checks > div')
        .filter({ has: page.locator('.rb-rule-no', { hasText: 'Does not meet the rule' }) });
      await expect(row.locator('dt')).toContainText('State of domicile');
    }
    await expect(page.getByRole('link', { name: /Start application/ })).toHaveCount(0);
    const text = await page.locator('body').innerText();
    for (const word of ['domicile_ur', '"36"', 'does_not_meet', 'not_eligible']) {
      expect(text, word).not.toContain(word);
    }
  });

  test('TC-R1-62-06 TC-R1-97-76 a profile that is not complete', async ({ page, drives }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, { ...P1, sections: ['personal'] });
    await open(page, '/drives');
    await expect(cards(page)).toHaveCount(3);
    const notice = page.locator('main .rb-notice').first();
    for (const word of ['Your profile is not complete', 'Address', 'Education', 'Language']) {
      await expect(notice).toContainText(word);
    }
    await expect(notice.getByRole('link')).toHaveAttribute('href', '/profile');
    const before = await notice.evaluate((node) => {
      const first = document.querySelector('main article');
      return first !== null && (node.compareDocumentPosition(first) & 4) !== 0;
    });
    expect(before).toBe(true);
    const content = await contentBoxOf(page.locator('main'));
    near((await boxOf(notice)).width, content.width, 'notice width');
    expect(await columnsOf(grid(page))).toBe(1);
    for (const card of await cards(page).all()) {
      await expect(card.locator('.rb-badge')).toHaveText('Complete your profile');
      // R1-151: the fee is not known, so the text has no "pay".
      await expect(card.locator('.rb-deadline')).toContainText('Last date to apply: ');
    }
    await expect(page.locator('.rb-checks')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Start application/ })).toHaveCount(0);
  });

  test('TC-R1-62-08 TC-R1-97-76 no drive: the empty state in the frame', async ({
    page,
    drives,
  }) => {
    await drives.setClock(T3);
    await page.setViewportSize(V1280);
    await drives.cand(page, P1);
    await open(page, '/drives');
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveText('Advertisements');
    const main = page.locator('main');
    await expect(main.getByText(t('en', 'drives.empty'), { exact: true })).toBeVisible();
    // R1-97: the text of the full list is not true with no drive.
    await expect(main.getByText(t('en', 'drives.intro'), { exact: true })).toHaveCount(0);
    await expect(page.locator('main article')).toHaveCount(0);
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);
  });

  test('TC-R1-62-09 Bengali cards', async ({ page, drives }) => {
    test.setTimeout(90_000);
    await drives.cand(page, P1);
    const cases = [
      { label: '(a)', viewport: V1280, size: '100' },
      { label: '(b)', viewport: V1280, size: '120' },
      { label: '(c)', viewport: V390, size: '100' },
    ] as const;
    for (const { label, viewport, size } of cases) {
      await setDisplayCookies(page.context(), { size }, ORIGIN);
      await page.setViewportSize(viewport);
      await open(page, '/bn/drives');
      await expect(page.getByRole('heading', { level: 1 }), label).toHaveText(
        t('bn', 'drives.title'),
      );
      await expect(cards(page), label).toHaveCount(3);
      const card = cards(page).nth(1);
      await expect(card.locator('h2'), label).toHaveText(NAME_BN);
      await expect(card.locator('.rb-id'), label).toHaveText('CONLADYCON24');
      const fee = card.locator('p', { hasText: '₹' });
      await expect(fee, label).toHaveCount(1);
      expect(await fee.innerText(), label).not.toMatch(/[0-9]/);
      expect(await fee.innerText(), label).toMatch(/[০-৯]/);
      expect(await card.locator('.rb-deadline').innerText(), label).not.toMatch(/[0-9]/);
      expect(await card.locator('.rb-deadline').innerText(), label).toMatch(/[০-৯]/);
      for (const badge of await cards(page).locator('.rb-badge').all()) {
        await expect(badge, label).toHaveText(t('bn', 'drives.badge.eligible'));
      }
      expect(await cutTexts(page, CARD_TEXTS), label).toEqual([]);
      for (const [index, each] of (await cards(page).all()).entries()) {
        const parts = [
          await boxOf(each.locator('h2')),
          await boxOf(each.locator('.rb-badge')),
          ...(index === 2 ? [] : [await boxOf(each.locator('p', { hasText: '₹' }))]),
          await boxOf(each.locator('.rb-deadline')),
        ];
        for (const [i, a] of parts.entries()) {
          for (const b of parts.slice(i + 1)) {
            expect(apart(a, b), `${label} card ${String(index + 1)} boxes`).toBe(true);
          }
        }
      }
      expect(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
    }
  });

  test('TC-R1-62-10 TC-R1-97-76 with A+ the grid does not cut a text', async ({ page, drives }) => {
    await drives.cand(page, P1);
    await setDisplayCookies(page.context(), { size: '120' }, ORIGIN);
    for (const viewport of [V1280, V1024, V768]) {
      const label = `${String(viewport.width)} px`;
      await page.setViewportSize(viewport);
      await open(page, '/drives');
      await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
      await expect(cards(page)).toHaveCount(3);
      expect(await cutTexts(page, CARD_TEXTS), label).toEqual([]);
      expect(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
      expect(await scrollWidth(page), label).toBe(viewport.width);
      expect(await columnsOf(grid(page)), label).toBe(1);
    }
  });

  // Lead request of 2026-12-17 (nit of PR #99): the card showed an empty band of 38 px more than
  // the card padding between the last rule row and the band "Last date", and 14 px between that
  // band and the foot. R1-97: the last date is in the facts above the rules, thus the last rule row
  // is directly above the foot, and the facts are directly above the rules.
  test('TC-R1-62-47 TC-R1-97-76 no empty band below the facts or below the last rule row', async ({
    page,
    drives,
  }) => {
    await drives.cand(page, P1);
    for (const viewport of [V1280, V390]) {
      await page.setViewportSize(viewport);
      await open(page, '/drives');
      await expect(cards(page)).toHaveCount(3);
      for (const index of [0, 1, 2]) {
        const label = `${String(viewport.width)} px card ${String(index + 1)}`;
        const card = cards(page).nth(index);
        const body = card.locator('.rb-card-body');
        const last = body.locator(':scope > :last-child');
        await expect(last, label).toHaveClass(/\brb-checks\b/);
        const pad = Number.parseFloat(await styleOf(body, 'padding-bottom'));
        const foot = await boxOf(card.locator('.rb-card-foot'));
        near(foot.top - (await boxOf(last)).bottom, pad, `${label} gap`, 0.5);
        const facts = await boxOf(card.locator('.rb-drive-fact').last());
        near((await boxOf(body)).top - facts.bottom, 0, `${label} facts to rules`, 0.5);
      }
    }
  });
});

// R1-97 Task C2 (package C, the sample `#drives`).
test.describe('the condensed advertisements', () => {
  const V1366 = { width: 1366, height: 768 };
  const V375 = { width: 375, height: 812 };
  const V320 = { width: 320, height: 800 };
  const FEES = { en: ['₹170', '₹170', '₹270'], bn: ['₹১৭০', '₹১৭০', '₹২৭০'] } as const;
  const LAST = ['29 March 2024, 11:59 pm', '5 April 2024, 11:59 pm', '7 April 2024, 11:59 pm'];

  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
  });

  test('TC-R1-97-63 the parts of each advertisement', async ({ page, drives }) => {
    await drives.setClock(T1);
    await drives.cand(page, P1);
    for (const lang of ['en', 'bn'] as const) {
      for (const viewport of [V1366, V375]) {
        const wide = viewport === V1366;
        await page.setViewportSize(viewport);
        await open(page, lang === 'en' ? '/drives' : '/bn/drives');
        await expect(page.locator('main .rb-inner-head h1')).toHaveText(t(lang, 'drives.title'));
        await oneColumn(page, `${lang} ${String(viewport.width)}`);
        for (const [index, data] of CARDS.entries()) {
          const label = `${lang} ${String(viewport.width)} card ${String(index + 1)}`;
          const card = cards(page).nth(index);
          if (lang === 'en') await expect(card.locator('h2'), label).toHaveText(data.name);
          await expect(card.locator('.rb-id'), label).toHaveText(data.number);
          const badge = card.locator('.rb-badge');
          await expect(badge, label).toHaveText(t(lang, 'drives.badge.eligible'));
          await expect(badge.locator('svg'), label).toHaveCount(1);
          const last = card.locator('.rb-deadline');
          if (lang === 'en') {
            await expect(last, label).toHaveText(
              t('en', 'drives.lastDate', { date: LAST[index] ?? '' }),
            );
          } else {
            await expect(last, label).toHaveText(/:\s*[০-৯]+ .+ ২০২৪, রাত ১১:৫৯$/);
          }
          const facts = card.locator('.rb-drive-fact');
          await expect(facts, label).toHaveText([
            t(lang, 'drives.fee', { amount: FEES[lang][index] ?? '' }),
            `${t(lang, 'frame.category')}: ${lang === 'en' ? 'General' : 'সাধারণ'}`,
          ]);

          // The facts are 1 strip below the head and above the rules.
          const [head, date, fee, category, body] = [
            await boxOf(card.locator('.rb-drive-head')),
            await boxOf(last),
            await boxOf(facts.nth(0)),
            await boxOf(facts.nth(1)),
            await boxOf(card.locator('.rb-card-body')),
          ];
          near(date.top, head.bottom, `${label} the last date is below the head`);
          near(category.top, fee.top, `${label} fee and category`);
          expect(category.left, label).toBeGreaterThanOrEqual(fee.right - 0.5);
          if (wide) {
            near(fee.top, date.top, `${label} 1 row of facts`);
            expect(fee.left, label).toBeGreaterThanOrEqual(date.right - 0.5);
          } else {
            near(fee.top, date.bottom, `${label} 2 rows of facts`);
          }
          near(body.top, fee.bottom, `${label} the rules are below the facts`);

          // Each rule has its result word at the right side.
          const rows = card.locator('.rb-checks > div');
          expect(await rows.count(), label).toBeGreaterThan(0);
          for (const row of await rows.all()) {
            const word = row.locator('dd > span').first();
            await expect(word, label).toHaveText(t(lang, 'eligible.meets'));
            await expect(word.locator('svg'), label).toHaveCount(1);
            if (!wide) continue;
            const text = await boxOf(row.locator('dt'));
            const result = await boxOf(word);
            // A rule with no value of the candidate is in the middle of its row, as the word.
            if ((await row.locator('dd > span').last().textContent()) === '')
              near((text.top + text.bottom) / 2, (result.top + result.bottom) / 2, label);
            expect(result.left, label).toBeGreaterThan(text.right);
            near(result.right, (await boxOf(row)).right, `${label} result at the right`);
          }
          // The quiet link to the advertisement (R1-150), then the main button.
          const name = await card.locator('h2').innerText();
          await expect(card.getByRole('link'), label).toHaveText([
            `${t(lang, 'home.open.see')}: ${name}`,
            `${t(lang, 'drives.start')} ${name}`,
          ]);
        }
        // No data has the file of "Information to applicants" or an age limit for the candidate.
        const main = page.locator('main');
        await expect(main.getByRole('button')).toHaveCount(0);
        await expect(main).not.toContainText(/Information to applicants|Age limit for you/i);
        expect(await cutTexts(page, CARD_TEXTS)).toEqual([]);
      }
    }
  });

  test('TC-R1-97-63 (lines) a date, a number with its unit and a slash stay on their line', async ({
    page,
    drives,
  }) => {
    await drives.setClock(T1);
    await drives.cand(page, P1);
    for (const size of ['100', '120'] as const) {
      await setDisplayCookies(page.context(), { size }, ORIGIN);
      for (const lang of ['en', 'bn'] as const) {
        await page.setViewportSize(V320);
        await open(page, lang === 'en' ? '/drives' : '/bn/drives');
        const label = `${lang} ${size}`;
        const broken = await page.locator('main article').evaluateAll((articles) => {
          const kept =
            /\d{1,2} (?:January|March|April) \d{4}|[০-৯]{1,2} \p{L}[\p{L}\p{M}]* [০-৯]{4}|\d+:\d+ [ap]m|রাত [০-৯]+:[০-৯]+|[\d০-৯]+ (?:years|months|days|বছর|মাস|দিন)|\S+ \/|₹[\d০-৯]+/gu;
          const found: string[] = [];
          for (const article of articles) {
            const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
              const holder = node.parentElement;
              if (holder === null || holder.closest('.rb-sr, svg') !== null) continue;
              const text = (node.textContent ?? '').replaceAll('\u00a0', ' ');
              for (const match of text.matchAll(kept)) {
                const range = document.createRange();
                range.setStart(node, match.index);
                range.setEnd(node, match.index + match[0].length);
                const tops = new Set(
                  Array.from(range.getClientRects(), (box) => Math.round(box.top)),
                );
                if (tops.size > 1) found.push(match[0]);
              }
            }
          }
          return found;
        });
        expect(broken, label).toEqual([]);
        // The rule has the full width of the card, with its result below it: no word is cut in 2.
        for (const row of await page.locator('main .rb-checks > div').all()) {
          const rule = await boxOf(row.locator('dt'));
          near(rule.width, (await boxOf(row)).width, `${label} rule`);
          expect((await boxOf(row.locator('dd > span').first())).top, label).toBeGreaterThan(
            rule.bottom - 0.5,
          );
        }
        expect(await page.evaluate(findReflowProblems, 320), label).toEqual([]);
        expect(await cutTexts(page, CARD_TEXTS), label).toEqual([]);
      }
    }
  });

  test('TC-R1-97-64 a candidate who cannot apply, and a profile that is not complete', async ({
    page,
    drives,
  }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1366);
    await drives.cand(page, P2);
    await open(page, '/drives');
    await expect(cards(page)).toHaveCount(3);
    for (const card of await cards(page).all()) {
      // The warning is below the rules, and the last fact is not an empty cell.
      const notice = await boxOf(card.locator('.rb-notice'));
      expect(notice.top).toBeGreaterThanOrEqual((await boxOf(card.locator('.rb-checks'))).bottom);
      inside(notice, await boxOf(card), 'notice');
      for (const fact of await card.locator('.rb-drive-fact').all()) {
        await expect(fact).toHaveText(/\S/);
      }
      await onlyAdvertLink(card);
      // The line below the facts has the full width of the card.
      for (const fact of await card.locator('.rb-deadline, .rb-drive-fact').all()) {
        expect(await styleOf(fact, 'border-bottom-width')).toBe('1px');
      }
    }
    await drives.cand(page, { ...P1, sections: ['personal'] });
    await open(page, '/drives');
    await expect(cards(page)).toHaveCount(3);
    for (const card of await cards(page).all()) {
      await expect(card.locator('.rb-drive-fact, .rb-card-body')).toHaveCount(0);
      await onlyAdvertLink(card);
      const box = await boxOf(card);
      const date = await boxOf(card.locator('.rb-deadline'));
      near(date.width, box.width, 'the only fact has the width of the card', 2.5);
      const foot = await boxOf(card.locator('.rb-card-foot'));
      near(foot.top, date.bottom, 'no empty band below the last date', 2);
      near(foot.bottom, box.bottom, 'no empty band below the links', 2);
    }
  });
});

/** The foot of a card with no main button has only the link to the advertisement (R1-150). */
async function onlyAdvertLink(card: Locator): Promise<void> {
  await expect(card.locator('.rb-card-foot').getByRole('link')).toHaveText([
    /^See the advertisement: /,
  ]);
}

/** The text as a part of a regular expression. */
function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
