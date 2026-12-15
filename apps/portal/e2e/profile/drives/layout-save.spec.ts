// The save of a step in layout A (R1-59): 1 saved text in the head of the step card (W4), no green
// notice "You saved each step", a double press, 2 tabs, a failed save in the step card, and the
// errors of the check in the step card with 1 error for each field (W6).
import type { Locator, Page, Request } from '@playwright/test';
import { V1280 } from '../../helpers';
import { ORIGIN } from '../world';
import { DBW, T1, expect, test } from './apply-world';
import {
  EDUCATION,
  SAVED,
  W,
  draftD1,
  draftD2,
  fillService,
  newEvents,
  stepCard,
  visibleCount,
} from './layout-world';

const CHANGED = 'Your application changed in another window. We loaded the latest answers.';
const SAVE = 'Save and continue';
const PUT_URL = '**/candidate/v1/drives/wbp_cons_2024/application/sections/*';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function group(page: Page, name: string): Locator {
  return main(page).getByRole('group', { name, exact: true });
}

function textbox(page: Page, name: string): Locator {
  return main(page).getByRole('textbox', { name, exact: true });
}

function h2(page: Page, name: string): Locator {
  return main(page).getByRole('heading', { level: 2, name, exact: true });
}

// The PUT requests of the draft that leave the page.
function puts(page: Page): Request[] {
  const list: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT') list.push(request);
  });
  return list;
}

/** true when the element `first` comes before the element `second` in the document. */
async function isBefore(first: Locator, second: Locator): Promise<boolean> {
  const handle = await second.elementHandle();
  return first.evaluate(
    (a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    handle,
  );
}

/** Records the class or id of each live region that holds the text from now (MutationObserver). */
async function watchLive(page: Page, text: string): Promise<void> {
  await page.evaluate((wanted) => {
    const seen: string[] = [];
    (window as unknown as { rbLiveSeen: string[] }).rbLiveSeen = seen;
    const check = (): void => {
      for (const element of Array.from(
        document.querySelectorAll<HTMLElement>('[role="status"], [aria-live]'),
      )) {
        if (!element.textContent.includes(wanted)) continue;
        const name = element.id === '' ? element.className : element.id;
        if (!seen.includes(name)) seen.push(name);
      }
    };
    new MutationObserver(check).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  }, text);
}

async function liveHolders(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { rbLiveSeen: string[] }).rbLiveSeen);
}

test.describe('the save of a step in layout A', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-59-31 W4: the saved text shows 1 time', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.goto(W);
    await expect(h2(page, 'Service')).toBeVisible();
    await fillService(page);
    const before = (await apply.driveEvents('application.draft_saved')).length;
    await watchLive(page, SAVED);
    await main(page).getByRole('button', { name: SAVE }).click();

    await expect(page).toHaveURL(`${ORIGIN}${W}?section=education`);
    await expect(h2(page, 'Education')).toBeFocused();
    await expect(stepCard(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
    expect(await visibleCount(page, SAVED)).toBe(1);
    await expect(page.locator('.rb-notice').filter({ hasText: SAVED })).toHaveCount(0);
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(3);
    expect((row?.field_values as Record<string, unknown>).service_group).toBe('H');
    expect(await newEvents(apply, 'application.draft_saved', before)).toBe(1);
    // The texts last: a live region can get its text some time after the mount of the step.
    await expect(
      page.locator('[role="status"], [aria-live]').filter({ hasText: SAVED }),
    ).toHaveCount(1);
    // Each live region that held the text since the click: only the head of the step card.
    expect(await liveHolders(page)).toStrictEqual(['rb-stepcard-saved']);
  });

  test('TC-R1-59-32 the green notice "You saved each step" is removed', async ({
    page,
    drives,
    apply,
  }) => {
    await draftD2(page, drives, apply);
    await page.goto(W);
    await expect(h2(page, 'Education')).toBeVisible();
    await textbox(page, 'Class X: year of pass').fill(String(EDUCATION.class_x_year));
    await group(page, 'Higher Secondary passed').getByRole('radio', { name: 'Yes' }).check();
    await textbox(page, 'Higher Secondary: year of pass').fill(String(EDUCATION.hs_year));
    await main(page).locator('[id="graduation_year"]').fill(String(EDUCATION.graduation_year));
    await main(page).getByRole('button', { name: SAVE }).click();
    await expect(h2(page, 'Photo, signature and documents')).toBeFocused();
    // R1-60 (P21): the upload step has a step card; the saved text is in its head, and the live
    // region of the page stays empty.
    await expect(stepCard(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
    await expect(page.locator('#rb-apply-live')).toHaveText('');
    expect(await page.content()).not.toContain('You saved each step');
    await expect(main(page).locator('.rb-notice-success')).toHaveCount(0);

    for (const section of ['personal', 'service', 'education']) {
      await page.goto(`${W}?section=${section}`);
      await expect(stepCard(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
      expect(await page.content(), section).not.toContain('You saved each step');
      await expect(main(page).locator('.rb-notice-success')).toHaveCount(0);
    }
  });

  test('TC-R1-59-33 double press of "Save and continue"', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.goto(W);
    await expect(h2(page, 'Service')).toBeVisible();
    await fillService(page);
    const before = (await apply.driveEvents('application.draft_saved')).length;
    const sent = puts(page);
    await main(page).getByRole('button', { name: SAVE }).dblclick({ delay: 25 });
    await expect(h2(page, 'Education')).toBeVisible();
    await expect(stepCard(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
    expect(sent).toHaveLength(1);
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(3);
    expect(await newEvents(apply, 'application.draft_saved', before)).toBe(1);
    await expect(main(page).getByText(CHANGED)).toHaveCount(0);
  });

  test('TC-R1-59-34 2 tabs save the same step', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    const tabB = await page.context().newPage();
    await tabB.setViewportSize(V1280);
    for (const tab of [page, tabB]) {
      await tab.goto(`${W}?section=service`);
      await expect(h2(tab, 'Service')).toBeVisible();
    }
    const before = (await apply.driveEvents('application.draft_saved')).length;

    await fillService(page);
    await main(page).getByRole('button', { name: SAVE }).click();
    await expect(h2(page, 'Education')).toBeVisible();

    await group(tabB, 'Service group').getByRole('radio', { name: 'None' }).check();
    await group(tabB, 'Non-commissioned officer').getByRole('radio', { name: 'Yes' }).check();
    await group(tabB, 'Military service').getByRole('radio', { name: 'No' }).check();
    await main(tabB).getByRole('button', { name: SAVE }).click();
    await expect(main(tabB).locator('.rb-notice').getByText(CHANGED)).toBeVisible();
    expect(await visibleCount(tabB, CHANGED)).toBe(1);
    await expect(
      tabB.locator('[role="status"], [aria-live], [role="alert"]').filter({ hasText: CHANGED }),
    ).toHaveCount(1);
    await expect(h2(tabB, 'Service')).toBeFocused();
    await expect(
      group(tabB, 'Service group').getByRole('radio', { name: 'Home Guard' }),
    ).toBeChecked();
    await expect(textbox(tabB, 'Service: years')).toHaveValue('3');
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(3);
    expect((row?.field_values as Record<string, unknown>).service_group).toBe('H');
    expect(await newEvents(apply, 'application.draft_saved', before)).toBe(1);
    await tabB.close();
  });

  test('TC-R1-59-35 (review) a failed save in the step card', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.goto(W);
    await expect(h2(page, 'Service')).toBeVisible();
    await fillService(page);
    const before = (await apply.driveEvents('application.draft_saved')).length;
    const UNAVAILABLE =
      'The applications of this drive are not available just now. Try again in a few minutes.';
    const FAILED = 'We could not save this step. Try again.';
    const TOO_LARGE = 'Your answers are too long to save. Make some answers shorter and try again.';
    // (review) A 413 (the body is larger than the limit of the API) gives the text of 422
    // draft_too_large (owner answer of 2026-12-15).
    const cases = [
      { status: 503, body: { error: 'drive_unavailable' }, text: UNAVAILABLE },
      { status: 500, body: {}, text: FAILED },
      { status: 422, body: { error: 'draft_too_large' }, text: TOO_LARGE },
      { status: 413, body: {}, text: TOO_LARGE },
    ];
    for (const item of cases) {
      const label = String(item.status);
      await page.route(PUT_URL, (route) =>
        route.fulfill({
          status: item.status,
          contentType: 'application/json',
          body: JSON.stringify(item.body),
        }),
      );
      await main(page).getByRole('button', { name: SAVE }).click();
      const notice = stepCard(page).locator('.rb-stepcard-body .rb-notice').filter({
        hasText: item.text,
      });
      await expect(notice, label).toBeVisible();
      expect(await visibleCount(page, item.text), label).toBe(1);
      await expect(notice, label).toHaveAttribute('role', 'alert');
      expect(await isBefore(notice, stepCard(page).locator('.rb-grouphead').first()), label).toBe(
        true,
      );
      await expect(page, label).toHaveURL(new RegExp(`${W}(\\?section=service)?$`));
      await expect(
        group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }),
        label,
      ).toBeChecked();
      await expect(stepCard(page).locator('.rb-stepcard-saved'), label).toHaveText(SAVED);
      const text = await main(page).innerText();
      for (const bad of [
        '503',
        '500',
        '413',
        '422',
        'drive_unavailable',
        'draft_too_large',
        'stack',
      ]) {
        expect(text, `${label} ${bad}`).not.toContain(bad);
      }
      await page.unroute(PUT_URL);
    }
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(2);
    expect(await newEvents(apply, 'application.draft_saved', before)).toBe(0);
  });

  test.describe('errors of the check', () => {
    const MESSAGES = [
      'Enter a number from 0 to 40 for "Service: years".',
      'Enter "Service: months".',
      'Enter "Service: days".',
      'Select an answer for "Non-commissioned officer".',
      'Select an answer for "Military service".',
    ];
    const IDS = ['service_years', 'service_months', 'service_days', 'nco', 'msp'];

    async function fiveErrors(page: Page): Promise<Request[]> {
      await page.goto(W);
      await expect(h2(page, 'Service')).toBeVisible();
      await group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }).check();
      await textbox(page, 'Service: years').fill('41');
      const sent = puts(page);
      await main(page).getByRole('button', { name: SAVE }).click();
      return sent;
    }

    test('TC-R1-59-37 errors of the check in the step card; focus on the summary', async ({
      page,
      drives,
      apply,
    }) => {
      await draftD1(page, drives, apply);
      const sent = await fiveErrors(page);
      const summary = stepCard(page).locator('.rb-stepcard-body .rb-errsum');
      await expect(summary).toBeFocused();
      expect(await isBefore(summary, stepCard(page).locator('.rb-grouphead').first())).toBe(true);
      await expect(summary.getByRole('heading')).toHaveText('There are 5 problems');
      const links = summary.getByRole('link');
      await expect(links).toHaveText(MESSAGES);
      for (const [index, id] of IDS.entries()) {
        await expect(links.nth(index)).toHaveAttribute('href', `#${id}`);
        await expect(main(page).locator(`[id="${id}"]`), id).toHaveAttribute(
          'aria-invalid',
          'true',
        );
        await expect(main(page).locator(`[id="${id}-error"]`), id).toHaveText(
          MESSAGES[index] ?? '',
        );
      }
      await expect(page).toHaveTitle(/^Error: /);
      expect(sent).toStrictEqual([]);
      await links.filter({ hasText: 'Enter "Service: months".' }).click();
      await expect(main(page).locator('#service_months')).toBeFocused();
    });

    test('TC-R1-59-38 W6 on a step: a new error on the same field replaces the old', async ({
      page,
      drives,
      apply,
    }) => {
      await draftD1(page, drives, apply);
      const sent = await fiveErrors(page);
      await expect(main(page).locator('.rb-errsum')).toBeFocused();
      await textbox(page, 'Service: years').fill('');
      await textbox(page, 'Service: months').fill('0');
      await textbox(page, 'Service: days').fill('0');
      await group(page, 'Non-commissioned officer').getByRole('radio', { name: 'No' }).check();
      await group(page, 'Military service').getByRole('radio', { name: 'No' }).check();
      await main(page).getByRole('button', { name: SAVE }).click();

      const summary = main(page).locator('.rb-errsum');
      await expect(summary).toBeFocused();
      await expect(summary.getByRole('link')).toHaveText(['Enter "Service: years".']);
      await expect(summary.getByRole('heading')).toHaveText('There is a problem');
      await expect(main(page)).not.toContainText('Enter a number from 0 to 40');
      await expect(main(page).locator('#service_years-error')).toHaveText(
        'Enter "Service: years".',
      );
      for (const id of IDS.slice(1)) {
        await expect(main(page).locator(`[id="${id}"]`), id).not.toHaveAttribute(
          'aria-invalid',
          'true',
        );
      }
      expect(sent).toStrictEqual([]);
    });
  });
});
