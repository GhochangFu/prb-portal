// The layout-A frame of the application steps (R1-59): the order of the page, the stepper states,
// the stepper on a phone, the side column (Eligibility check and Help) and the read-only view of a
// closed drive.
import { t } from '@prb/ui';
import { parseCssColor } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { V1280, V390, axeViolations } from '../../helpers';
import { ORIGIN } from '../world';
import { P1, T1, expect, test } from './apply-world';
import {
  AFTER_CLOSE,
  NAME,
  W,
  boxOf,
  draftD1,
  draftD2,
  stepper,
  visibleCount,
} from './layout-world';

const STRIP: readonly (readonly [string, string])[] = [
  ['Advt. no.', 'CONLADYCON24'],
  ['Category', 'General'],
  ['Fee', '₹170'],
  ['Last date', '5 April 2024, 11:59 pm'],
];

function main(page: Page): Locator {
  return page.getByRole('main');
}

function h2(page: Page, name: string): Locator {
  return main(page).getByRole('heading', { level: 2, name, exact: true });
}

/** The computed value of a custom property of `html`, as `rgb(r, g, b)`. */
async function tokenRgb(page: Page, name: string): Promise<string> {
  const value = await page.evaluate(
    (property) => getComputedStyle(document.documentElement).getPropertyValue(property),
    name,
  );
  return rgb(value);
}

function rgb(value: string): string {
  const [r, g, b] = parseCssColor(value);
  return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
}

/** true when a comes before b in the DOM. */
async function before(a: Locator, b: Locator): Promise<boolean> {
  const handle = await b.elementHandle();
  return a.evaluate(
    (first, second) =>
      (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    handle,
  );
}

async function stripPairs(page: Page): Promise<[string, string][]> {
  return main(page)
    .locator('dl.rb-strip > div')
    .evaluateAll((pairs) =>
      pairs.map((pair): [string, string] => [
        (pair.querySelector('dt')?.textContent ?? '').trim(),
        (pair.querySelector('.rb-strip-value')?.textContent ?? '').trim(),
      ]),
    );
}

test.describe('the layout-A frame of the application steps', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-59-11 order of the page on step 2 at 1280 px', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.goto(W);
    await expect(h2(page, 'Service')).toBeVisible();

    const crumbs = main(page).getByRole('navigation', { name: 'Breadcrumb', exact: true });
    const title = main(page).locator('.rb-la-title');
    const h1 = title.getByRole('heading', { level: 1 });
    const strip = title.locator('dl.rb-strip');
    const steps = stepper(page);
    const workspace = main(page).locator('.rb-workspace');
    const work = workspace.locator('.rb-workspace-main');
    const side = workspace.locator('.rb-workspace-side');

    await expect(crumbs).toBeVisible();
    await expect(crumbs.locator('ol')).toHaveCSS('font-size', '12px');
    await expect(title).toHaveCount(1);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(h1).toHaveText(NAME);
    await expect(strip).toBeVisible();
    await expect(steps).toBeVisible();
    await expect(workspace).toBeVisible();

    const order = [crumbs, title, steps, workspace];
    for (let index = 0; index + 1 < order.length; index += 1) {
      const a = order[index] as Locator;
      const b = order[index + 1] as Locator;
      expect(await before(a, b), `DOM order ${String(index)}`).toBe(true);
      expect((await boxOf(a)).top, `top order ${String(index)}`).toBeLessThan((await boxOf(b)).top);
    }
    expect(await before(work, side)).toBe(true);

    const h1Box = await boxOf(h1);
    const stripBox = await boxOf(strip);
    expect(stripBox.top).toBeLessThan(h1Box.bottom);
    expect(stripBox.left).toBeGreaterThan(h1Box.right);

    const workBox = await boxOf(work);
    const sideBox = await boxOf(side);
    expect(Math.abs(sideBox.width - 300)).toBeLessThanOrEqual(0.5);
    expect(sideBox.left).toBeGreaterThan(workBox.right);
    expect(Math.abs(sideBox.top - workBox.top)).toBeLessThanOrEqual(1);

    expect(await stripPairs(page)).toEqual(STRIP);
    await expect(main(page).locator('.rb-vsteps')).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Your application' })).toHaveCount(0);
    await expect(main(page).locator('progress')).toHaveCount(0);
    await expect(main(page).locator('.rb-aside')).toHaveCount(0);
  });

  test('TC-R1-59-15 stepper states on step 2', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.goto(W);
    await expect(h2(page, 'Service')).toBeVisible();
    const items = stepper(page).locator('ol > li');
    await expect(items).toHaveCount(5);
    await expect(items.locator('.rb-hstep-name')).toHaveText([
      'Personal details',
      'Service',
      'Education',
      'Photo, signature and documents',
      'Preview and submit',
    ]);

    const one = items.nth(0);
    await expect(one.locator('a[href="/drives/wbp_cons_2024/apply?section=personal"]')).toHaveCount(
      1,
    );
    await expect(one.locator('.rb-hstep-state')).toHaveText('Completed');
    await expect(one.locator('svg[aria-hidden="true"]')).toHaveCount(1);

    const two = items.nth(1);
    await expect(two.locator('a')).toHaveCount(0);
    await expect(two).toHaveAttribute('aria-current', 'step');
    await expect(two.locator('.rb-hstep-state')).toHaveText('In progress');
    // R1-96: the current step is an orange box (before: a soft ground with a line of 3 px).
    const style = await two.evaluate((element) => {
      const computed = getComputedStyle(element);
      return {
        background: computed.backgroundColor,
        width: computed.borderBottomWidth,
        style: computed.borderBottomStyle,
        color: computed.borderBottomColor,
      };
    });
    expect(rgb(style.background)).toBe(await tokenRgb(page, '--primary'));
    expect(style.width).toBe('1px');
    expect(style.style).toBe('solid');
    expect(rgb(style.color)).toBe(await tokenRgb(page, '--primary-edge'));

    for (const index of [2, 3]) {
      await expect(items.nth(index).locator('a')).toHaveCount(0);
      await expect(items.nth(index).locator('.rb-hstep-state')).toHaveText('Not started');
    }
    const five = items.nth(4);
    await expect(five.locator('a')).toHaveCount(0);
    await expect(five.locator('.rb-hstep-state')).toHaveText('Locked');
    await expect(five.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    await expect(stepper(page).locator('[aria-current]')).toHaveCount(1);

    await stepper(page)
      .getByRole('link', { name: /Personal details/ })
      .click();
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=personal`);
    await expect(h2(page, 'Personal details')).toBeVisible();
  });

  test('TC-R1-59-16 W5: a completed current step shows the tick', async ({
    page,
    drives,
    apply,
  }) => {
    await draftD2(page, drives, apply);
    await page.goto(`${W}?section=personal`);
    await expect(h2(page, 'Personal details')).toBeVisible();
    const items = stepper(page).locator('ol > li');
    const one = items.nth(0);
    await expect(one).toHaveAttribute('aria-current', 'step');
    await expect(one).toHaveAttribute('data-state', 'completed');
    await expect(one.locator('.rb-hstep-state')).toHaveText('Completed');
    await expect(one.locator('.rb-hstep-mark svg')).toHaveCount(1);
    await expect(one.locator('a')).toHaveCount(0);
    await expect(one).not.toContainText('In progress');
    await expect(items.nth(1).locator('a')).toHaveCount(1);
    await expect(items.nth(1).locator('.rb-hstep-state')).toHaveText('Completed');
    await expect(items.nth(2)).not.toHaveAttribute('aria-current', /.*/);
    await expect(items.nth(2).locator('.rb-hstep-state')).toHaveText('Not started');
    await expect(items.nth(2).locator('a')).toHaveCount(0);

    await page.goto(`${W}?section=service`);
    await expect(h2(page, 'Service')).toBeVisible();
    const two = items.nth(1);
    await expect(two).toHaveAttribute('aria-current', 'step');
    await expect(two.locator('.rb-hstep-state')).toHaveText('Completed');
    await expect(two.locator('.rb-hstep-mark svg')).toHaveCount(1);
    await expect(two.locator('a')).toHaveCount(0);
    await expect(items.nth(0).locator('a')).toHaveCount(1);
  });

  test('TC-R1-59-19 stepper on a phone', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.setViewportSize(V390);
    await page.goto(W);
    await expect(h2(page, 'Service')).toBeVisible();
    await expect(stepper(page).getByText('Step 2 of 5: Service', { exact: true })).toBeVisible();
    await expect(stepper(page).locator('ol')).toBeHidden();
    await expect(stepper(page).getByRole('listitem')).toHaveCount(0);
    const button = stepper(page).getByRole('button', { name: 'All steps' });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    const box = await boxOf(button);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const states = ['Completed', 'In progress', 'Not started', 'Not started', 'Locked'];
    const items = stepper(page).locator('ol > li');
    await expect(items).toHaveCount(5);
    for (const [index, state] of states.entries()) {
      await expect(items.nth(index)).toBeVisible();
      await expect(items.nth(index).locator('.rb-hstep-state')).toHaveText(state);
    }
    await stepper(page)
      .getByRole('link', { name: /Personal details/ })
      .click();
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=personal`);

    await page.goto(`/bn${W}`);
    const line = t('bn', 'frame.progress', { n: '২', total: '৫', step: 'পরিষেবা' });
    const lineText = stepper(page, 'bn').locator('.rb-hstepper-line > span');
    await expect(lineText).toHaveText(line);
    expect(line).not.toMatch(/[0-9]/);
  });

  test('TC-R1-59-29 Eligibility check in the side column', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.goto(W);
    const side = main(page).locator('.rb-workspace-side');
    await expect(side.getByRole('heading', { level: 2, name: 'Eligibility check' })).toBeVisible();
    const tables = side.locator('table');
    await expect(tables).toHaveCount(1);
    await expect(tables.locator('thead th')).toHaveText(['Rule', 'Result']);

    const answer = await page.request.get('/candidate/v1/drives/wbp_cons_2024/application');
    expect(answer.status()).toBe(200);
    const body = (await answer.json()) as {
      eligibility: { rules: { ruleId: string; text: { en: string } }[] };
    };
    const rules = body.eligibility.rules;
    expect(rules.length).toBeGreaterThan(0);
    const rows = tables.locator('tbody tr');
    await expect(rows).toHaveCount(rules.length);
    for (let index = 0; index < rules.length; index += 1) {
      const row = rows.nth(index);
      const badge = row.locator('.rb-badge');
      await expect(badge).toHaveCount(1);
      await expect(badge).toHaveText(
        /^(Meets the rule|Does not meet the rule|Checked in the application form)$/,
      );
      await expect(badge.locator('svg[aria-hidden="true"]')).toHaveCount(1);
      const th = row.locator('th');
      const boxes = await th.evaluate((element) => {
        const text = Array.from(element.childNodes).find(
          (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '',
        );
        const range = document.createRange();
        if (text !== undefined) range.selectNodeContents(text);
        const box = element.getBoundingClientRect();
        return {
          textBottom: range.getBoundingClientRect().bottom,
          width: box.width,
          cut:
            element.scrollWidth > element.clientWidth + 1 ||
            element.scrollHeight > element.clientHeight + 1,
        };
      });
      const badgeBox = await boxOf(badge);
      expect(badgeBox.top, `row ${String(index)}`).toBeGreaterThanOrEqual(boxes.textBottom - 0.5);
      expect(boxes.width, `row ${String(index)}`).toBeGreaterThan(120);
      expect(boxes.cut, `row ${String(index)}`).toBe(false);
    }
    await expect(page.locator('#rb-apply-eligibility')).toHaveCount(0);
  });

  test('TC-R1-59-30 Help card', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.goto(W);
    const help = main(page)
      .locator('section')
      .filter({ has: page.getByRole('heading', { level: 2, name: 'Help', exact: true }) });
    await expect(help).toHaveCount(1);
    const links = help.getByRole('link');
    await expect(links).toHaveText([
      'Information to applicants',
      'How to apply',
      'FAQ',
      'Raise a query',
    ]);
    const hrefs = ['/help#information', '/help#how', '/help#faq', '/help#query'];
    for (const [index, href] of hrefs.entries()) {
      await expect(links.nth(index)).toHaveAttribute('href', href);
      const box = await boxOf(links.nth(index));
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.height).toBeGreaterThanOrEqual(24);
    }
    expect(await before(main(page).locator('.rb-workspace-main'), help)).toBe(true);

    await page.setViewportSize(V390);
    await page.goto(`/bn${W}`);
    const bnHelp = main(page)
      .locator('section')
      .filter({
        has: page.getByRole('heading', { level: 2, name: t('bn', 'side.help'), exact: true }),
      });
    const bnLinks = bnHelp.getByRole('link');
    await expect(bnLinks).toHaveText([
      t('bn', 'side.information'),
      t('bn', 'nav.how'),
      t('bn', 'side.faq'),
      t('bn', 'footer.linkQuery'),
    ]);
    for (let index = 0; index < 4; index += 1) {
      const link = bnLinks.nth(index);
      await expect(link).toHaveAttribute('href', /^\/bn\/help/);
      const box = await boxOf(link);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    expect(await before(main(page).locator('.rb-workspace-main'), bnHelp)).toBe(true);
  });

  test('TC-R1-59-42 window closed: the read-only view still works', async ({
    page,
    world,
    drives,
    apply,
  }) => {
    // A draft, a log-in and axe: the limit of the other axe tests of this folder (review of #80).
    test.setTimeout(120_000);
    const input = await draftD2(page, drives, apply, P1);
    await drives.setClock(AFTER_CLOSE);
    await world.logIn(page, input);
    await page.goto(W);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(NAME);
    const last = main(page).locator('dl.rb-strip > div').filter({ hasText: 'Last date' });
    await expect(last.locator('.rb-strip-value')).toHaveText('5 April 2024, 11:59 pm');
    const closed = 'Applications for this drive closed on 5 April 2024, 11:59 pm.';
    await expect(main(page).getByText(closed)).toBeVisible();
    expect(await visibleCount(page, closed)).toBe(1);
    for (const value of ['15 June 1995', 'Male', 'General', 'West Bengal', 'Home Guard']) {
      await expect(main(page)).toContainText(value);
    }
    const years = main(page).locator('.rb-review-row').filter({ hasText: 'Service: years' });
    await expect(years).toHaveCount(1);
    await expect(years).toContainText('3');
    await expect(main(page).locator('form')).toHaveCount(0);
    await expect(main(page).locator('input')).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: 'Save and continue' })).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: 'Save draft' })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });
});
