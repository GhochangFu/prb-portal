// The line breaks and the edges that the look check of the inner pages found (R1-97 Task C8): a
// time or a date does not break in the middle, the button of the steps stays on 1 line, and the
// link of a warning starts at the left edge of its text. The accounts are synthetic.
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { setDisplayCookies } from '../../helpers';
import { P1, P2, T1, expect, test } from '../drives/apply-world';
import { W, boxOf, stepper } from '../drives/layout-world';
import { ORIGIN } from '../world';

/** Each date or time in the elements that is on more than 1 line. `found` is the number of them. */
function broken(items: Locator): Promise<{ found: number; bad: string[] }> {
  return items.evaluateAll((elements) => {
    // `রাত ১১:৫৯`, `11:59 pm`, `1 January 2024` and `১ জানুয়ারি ২০২৪`.
    const kept =
      /[0-9০-৯]{1,2}:[0-9০-৯]{2} [ap]m|(?:রাত|দুপুর|সকাল|বিকেল|সন্ধ্যা|ভোর) [0-9০-৯]{1,2}:[0-9০-৯]{2}|[0-9০-৯]{1,2} [\p{L}\p{M}]+ [0-9০-৯]{4}/gu;
    let found = 0;
    const bad: string[] = [];
    for (const element of elements) {
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
        nodes.push(node as Text);
      const at = (offset: number): [Text, number] => {
        let left = offset;
        for (const node of nodes) {
          if (left <= node.length) return [node, left];
          left -= node.length;
        }
        throw new Error('no text');
      };
      const text = nodes
        .map((node) => node.data)
        .join('')
        .replaceAll('\u00a0', ' ');
      for (const match of text.matchAll(kept)) {
        found += 1;
        const range = document.createRange();
        range.setStart(...at(match.index));
        range.setEnd(...at(match.index + match[0].length));
        const lines = Array.from(range.getClientRects())
          .filter((box) => box.width > 1)
          .map((box) => Math.round(box.bottom));
        if (Math.max(...lines) - Math.min(...lines) > 8) bad.push(match[0]);
      }
    }
    return { found, bad };
  });
}

async function show(page: Page, path: string, width: number, size: '100' | '120'): Promise<void> {
  await setDisplayCookies(page.context(), { size }, ORIGIN);
  await page.setViewportSize({ width, height: 768 });
  await page.goto(path);
}

test('TC-R1-97-77 (breaks) no date or time of the frame breaks, and the steps button has 1 line', async ({
  page,
  drives,
  apply,
}) => {
  test.setTimeout(120_000);
  await drives.setClock(T1);
  await drives.cand(page, P1);
  expect((await apply.draft(page)).status()).toBe(201);
  for (const lang of ['en', 'bn'] as const) {
    for (const [width, size] of [
      [320, '100'],
      [320, '120'],
      [375, '100'],
      [375, '120'],
      [768, '120'],
      [1024, '100'],
      [1024, '120'],
      [1366, '100'],
      [1366, '120'],
    ] as const) {
      const where = `${lang} ${String(width)} ${size}`;
      await show(page, `${lang === 'bn' ? '/bn' : ''}${W}?section=uploads`, width, size);
      await expect(page.locator('.rb-bar-panel[data-open]')).toBeAttached();
      const main = page.getByRole('main');
      const date = await broken(main.locator('.rb-strip-warning .rb-strip-value'));
      expect(date.found, where).toBe(2);
      expect.soft(date.bad, `${where} last date`).toEqual([]);
      const rules = await broken(main.locator('.rb-sidetable tbody th'));
      expect(rules.found, where).toBeGreaterThan(0);
      expect.soft(rules.bad, `${where} rules`).toEqual([]);
      if (width < 768) {
        const toggle = stepper(page, lang).getByRole('button', {
          name: t(lang, 'stepper.allSteps'),
        });
        const lines = await toggle.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size;
        });
        expect.soft(lines, `${where} steps button`).toBe(1);
      }
    }
  }
});

test('TC-R1-97-77 (link) the profile link of a card starts at the left edge of the warning', async ({
  page,
  drives,
}) => {
  await drives.setClock(T1);
  await drives.seedD4();
  await drives.cand(page, P2);
  for (const width of [375, 1366]) {
    await show(page, '/drives', width, '100');
    const notice = page.locator('main .rb-drive-grid .rb-notice').first();
    const text = await boxOf(notice.locator('p').first());
    const link = notice.getByRole('link', { name: t('en', 'drives.editProfile') });
    const left = await link.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().left;
    });
    expect(Math.abs(left - text.left), String(width)).toBeLessThan(2);
    if (width === 375) expect((await boxOf(link)).height).toBeGreaterThanOrEqual(44);
  }
});

test('TC-R1-97-77 (rule) on a phone the result is below its rule, and the rule has the full width', async ({
  page,
  drives,
}) => {
  await drives.setClock(T1);
  await drives.seedD4();
  await drives.cand(page, P1);
  for (const path of ['/drives', '/bn/drives']) {
    for (const width of [375, 390, 479]) {
      const where = `${path} ${String(width)}`;
      await show(page, path, width, '100');
      const row = page.locator('main .rb-drive-grid .rb-checks > div').first();
      const rule = await boxOf(row.locator('dt'));
      const all = await boxOf(row);
      expect(Math.abs(rule.right - all.right), where).toBeLessThan(1);
      const result = await boxOf(row.locator('dd > span').first());
      expect(result.top, where).toBeGreaterThanOrEqual(rule.bottom);
      expect(Math.abs(result.left - rule.left), where).toBeLessThan(1);
    }
  }
});
