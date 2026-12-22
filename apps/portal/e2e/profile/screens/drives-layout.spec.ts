// The Advertisements list in layout A (R1-62, revamp §6.5): the cards in 2 columns from 768 px,
// the compact sizes, the overall eligibility badge, and the sizes of the profile screen in layout A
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

/** At a width under 768 px: 1 column, each card as wide as the content box of main. */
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
    expect(await father.evaluate((element) => element.getBoundingClientRect().height)).toBe(32);
  });

  test('TC-R1-62-01 2 columns of cards at 1280 px', async ({ page, drives }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, P1);
    await open(page, '/drives');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Advertisements');
    await expect(cards(page)).toHaveCount(3);
    await expect(cards(page).locator('h2')).toHaveText(CARDS.map((card) => card.name));

    const [b1, b2, b3] = [
      await boxOf(cards(page).nth(0)),
      await boxOf(cards(page).nth(1)),
      await boxOf(cards(page).nth(2)),
    ];
    near(b2.top, b1.top, 'card 2 top');
    expect(b2.left, 'card 2 left').toBeGreaterThan(b1.right);
    expect(b3.top, 'card 3 top').toBeGreaterThanOrEqual(b1.bottom - 0.5);
    near(b3.left, b1.left, 'card 3 left', 0.5);
    near(b2.width, b1.width, 'card widths');
    const gap = parseFloat(await styleOf(grid(page), 'column-gap'));
    const content = await contentBoxOf(page.locator('main'));
    near(2 * b1.width + gap, content.width, '2 columns and the gap');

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

  test('TC-R1-62-02 1 column on a phone; the boundary 767 and 768 px', async ({ page, drives }) => {
    await drives.cand(page, P1);
    await page.setViewportSize(V768);
    await open(page, '/drives');
    await expect(cards(page)).toHaveCount(3);
    expect(await columnsOf(grid(page)), '768 px').toBe(2);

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

  test('TC-R1-62-05 a candidate who cannot apply', async ({ page, drives }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, P2);
    await open(page, '/drives');
    await expect(cards(page)).toHaveCount(3);
    expect(await columnsOf(grid(page))).toBe(2);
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

  test('TC-R1-62-06 a profile that is not complete', async ({ page, drives }) => {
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
    expect(await columnsOf(grid(page))).toBe(2);
    for (const card of await cards(page).all()) {
      await expect(card.locator('.rb-badge')).toHaveText('Complete your profile');
      await expect(card.locator('.rb-deadline')).toContainText('Last date to apply and pay');
    }
    await expect(page.locator('.rb-checks')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Start application/ })).toHaveCount(0);
  });

  test('TC-R1-62-08 no drive: the empty state in the frame', async ({ page, drives }) => {
    await drives.setClock(T3);
    await page.setViewportSize(V1280);
    await drives.cand(page, P1);
    await open(page, '/drives');
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveText('Advertisements');
    const main = page.locator('main');
    await expect(main.getByText(t('en', 'drives.empty'), { exact: true })).toBeVisible();
    await expect(main.getByText(t('en', 'drives.intro'), { exact: true })).toBeVisible();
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

  test('TC-R1-62-10 with A+ the grid does not cut a text', async ({ page, drives }) => {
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
      const columns = await columnsOf(grid(page));
      if (viewport === V1280) expect(columns, label).toBe(2);
      else expect([1, 2], label).toContain(columns);
    }
  });

  // Lead request of 2026-12-17 (nit of PR #99): the card showed an empty band of 38 px more than
  // the card padding between the last rule row and the band "Last date", and 14 px between that
  // band and the foot. The 3rd card at 1280 px is alone in its
  // row, and each card at 390 px is alone in its row: no equal-height stretch adds space there.
  test('TC-R1-62-47 no empty band between the last rule row and the last date', async ({
    page,
    drives,
  }) => {
    await drives.cand(page, P1);
    for (const [viewport, indexes] of [
      [V1280, [2]],
      [V390, [0, 1, 2]],
    ] as const) {
      await page.setViewportSize(viewport);
      await open(page, '/drives');
      await expect(cards(page)).toHaveCount(3);
      for (const index of indexes) {
        const label = `${String(viewport.width)} px card ${String(index + 1)}`;
        const card = cards(page).nth(index);
        const body = card.locator('.rb-card-body');
        const last = body.locator(':scope > :last-child');
        await expect(last, label).toHaveClass(/\brb-checks\b/);
        const pad = Number.parseFloat(await styleOf(body, 'padding-bottom'));
        const gap = (await boxOf(card.locator('.rb-deadline'))).top - (await boxOf(last)).bottom;
        near(gap, pad, `${label} gap`, 0.5);
        const deadline = await boxOf(card.locator('.rb-deadline'));
        const foot = await boxOf(card.locator('.rb-card-foot'));
        near(foot.top - deadline.bottom, 0, `${label} last date to foot`, 0.5);
      }
    }
  });
});

/** The text as a part of a regular expression. */
function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
