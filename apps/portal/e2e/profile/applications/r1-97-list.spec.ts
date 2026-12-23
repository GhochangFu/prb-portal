// The condensed page "My applications" (R1-97 Task C7): 1 low card for each application with a head
// (name, state, number) and 1 bar (date, actions). The accounts and the rows are synthetic.
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { THEMES, V320, V375, axeViolations, setDisplayCookies } from '../../helpers';
import { boxOf, cutTexts } from '../drives/layout-world';
import { ORIGIN } from '../world';
import { NAMES, NOW, P1, PAGE, card, expect, test, withRows } from './applications-world';

const V1366 = { width: 1366, height: 768 };
const TEXTS = 'h1, h2, article p, .rb-id, .rb-badge, .rb-btn, .rb-empty p';
/** A cancelled and a held application on 2 more drives (the page reads the names of their files). */
const HELD = {
  drive: 'kp_si_2023',
  applicationId: 9,
  applicationNo: 'KS23000009',
  state: 'held',
  paymentState: 'not_required',
} as const;

function cards(page: Page): Locator {
  return page.locator('main article');
}

async function open(page: Page, lang: 'en' | 'bn' = 'en'): Promise<void> {
  await page.goto(`${lang === 'bn' ? '/bn' : ''}${PAGE}`);
  await expect(page.locator('h1')).toBeVisible();
  await page.waitForLoadState('networkidle');
}

async function heightOf(locator: Locator): Promise<number> {
  const box = await boxOf(locator);
  return box.bottom - box.top;
}

test.describe('the condensed page My applications', () => {
  test.beforeEach(async ({ drives }) => {
    test.setTimeout(180_000);
    await drives.setClock(NOW);
  });

  test('TC-R1-97-74 3 applications: the order, the states, the numbers, the dates and the actions', async ({
    page,
    drives,
    apps,
  }) => {
    await withRows(page, drives, apps, P1);
    for (const size of [V1366, V375]) {
      const label = String(size.width);
      await page.setViewportSize(size);
      await open(page);
      await expect(cards(page).locator('h2')).toHaveText([
        NAMES.wbp_si_2024,
        NAMES.kp_cons_2024,
        NAMES.wbp_cons_2024,
      ]);
      await expect(cards(page).locator('.rb-badge')).toHaveText([
        'Draft – not submitted',
        'Submitted – fee not paid',
        'Submitted – complete',
      ]);
      await expect(cards(page).locator('.rb-id')).toHaveText(['KC000007', 'WC000001']);
      await expect(cards(page).locator('.rb-dateline')).toHaveText([
        'Started: 10 March 2024, 2:00 pm',
        'Last change: 10 March 2024, 1:00 pm',
        'Last change: 10 March 2024, 12:00 pm',
      ]);
      const [si, kp, wbp] = [NAMES.wbp_si_2024, NAMES.kp_cons_2024, NAMES.wbp_cons_2024].map(
        (name) => card(page, name),
      ) as [Locator, Locator, Locator];
      await expect(si.getByRole('link', { name: /^Continue the application/ })).toBeVisible();
      const pay = kp.getByRole('button', { name: 'Pay the fee', exact: true });
      await expect(pay).toHaveAttribute('aria-disabled', 'true');
      await expect(pay).toHaveAccessibleDescription('Payment is not open yet.');
      await expect(kp.getByText('Payment is not open yet.', { exact: true })).toBeVisible();
      await expect(wbp.getByRole('link', { name: /^Download the application/ })).toBeVisible();
      expect(await cutTexts(page, TEXTS), label).toEqual([]);
      expect(await page.evaluate(findReflowProblems, size.width), label).toEqual([]);

      for (const one of [si, kp, wbp]) {
        const [title, badge, date] = [
          await boxOf(one.locator('h2')),
          await boxOf(one.locator('.rb-badge')),
          await boxOf(one.locator('.rb-dateline')),
        ];
        const action = await boxOf(one.locator('.rb-btn'));
        if (size === V1366) {
          // The state is at the right of the name; the date and the action are in 1 row.
          expect(badge.left, label).toBeGreaterThan(title.left + 400);
          expect(action.left, label).toBeGreaterThan(date.right);
          expect(action.top, label).toBeLessThan(date.bottom);
          expect(await heightOf(one), label).toBeLessThanOrEqual(150);
        } else {
          expect(badge.top, label).toBeGreaterThanOrEqual(title.bottom - 1);
          expect(action.top, label).toBeGreaterThanOrEqual(date.bottom - 1);
          expect(action.bottom - action.top, label).toBeGreaterThanOrEqual(44);
        }
      }
    }
  });

  test('TC-R1-97-74 a held and a cancelled application: the state word and no action', async ({
    page,
    drives,
    apps,
  }) => {
    const input = await drives.cand(page, P1);
    const id = await apps.accountId(input.mobile);
    await apps.seedRow(id, HELD);
    await apps.seedRow(id, {
      ...HELD,
      drive: 'wbp_cons_2024',
      applicationId: 8,
      applicationNo: 'WC000008',
      state: 'cancelled',
    });
    for (const size of [V1366, V375]) {
      await page.setViewportSize(size);
      for (const lang of ['en', 'bn'] as const) {
        const label = `${lang} ${String(size.width)}`;
        await open(page, lang);
        await expect(cards(page), label).toHaveCount(2);
        const stateOf = (no: string): Locator =>
          cards(page).filter({ hasText: no }).locator('.rb-badge');
        await expect(stateOf('KS23000009')).toHaveText(t(lang, 'applications.state.other'));
        await expect(stateOf('WC000008')).toHaveText(t(lang, 'applications.state.cancelled'));
        await expect(cards(page).locator('a, button'), label).toHaveCount(0);
        await expect(cards(page).locator('.rb-dateline'), label).toHaveCount(2);
        expect(await cutTexts(page, TEXTS), label).toEqual([]);
      }
    }
  });

  test('TC-R1-97-74 no application: the empty text and its link', async ({
    page,
    drives,
    apps,
  }) => {
    const input = await drives.cand(page, P1);
    expect(await apps.paymentState(await apps.accountId(input.mobile), 'wbp_cons_2024')).toBe(
      undefined,
    );
    for (const size of [V1366, V375]) {
      await page.setViewportSize(size);
      await open(page);
      await expect(cards(page)).toHaveCount(0);
      const empty = page.locator('main .rb-empty');
      await expect(empty.locator('h2')).toHaveText('You have no applications yet.');
      await expect(empty.getByRole('link', { name: 'See the advertisements' })).toHaveAttribute(
        'href',
        '/drives',
      );
      expect(await heightOf(empty)).toBeLessThanOrEqual(170);
    }
  });

  test('TC-R1-97-74 the 3 themes, 320 px and A+', async ({ page, context, drives, apps }) => {
    await withRows(page, drives, apps, P1);
    await page.setViewportSize(V1366);
    for (const theme of THEMES) {
      await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
      await open(page);
      expect(await axeViolations(page), theme).toEqual([]);
    }
    for (const size of ['100', '120'] as const) {
      await setDisplayCookies(context, { theme: 'light', size }, ORIGIN);
      for (const viewport of [V375, V320]) {
        await page.setViewportSize(viewport);
        for (const lang of ['en', 'bn'] as const) {
          const label = `${lang} ${String(viewport.width)} ${size}`;
          await open(page, lang);
          expect(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
          expect(await cutTexts(page, TEXTS), label).toEqual([]);
          // The first part of a name with a slash ends with the slash.
          const starts = await cards(page)
            .locator('h2 .rb-namepart')
            .evaluateAll((parts) => parts.map((part) => part.textContent.trim().startsWith('/')));
          expect(starts, label).toEqual(Array<boolean>(6).fill(false));
        }
      }
    }
  });
});
