// The final submit in the browser (R1-16): no page without a session, the flow at 1280 px and on a
// phone, the read-only page after the submit, a refusal of the server with the profile link, a
// double press, a second tab, and no candidate value in the browser log.
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page, Request } from '@playwright/test';
import { V1280, V390 } from '../../helpers';
import { ORIGIN } from '../world';
import { NAME, W, boxOf, stepCard, stepper, visibleCount } from './layout-world';
import {
  CONF,
  PREVIEW,
  S,
  applicationRows,
  changePersonalByApi,
  checkboxes,
  draftD4,
  fillPreview,
  openPreview,
  removeAddress,
  setAccountName,
  submitAndWait,
  submitButton,
  submitted,
} from './submit-world';
import { FILES_ORIGIN, T1, expect, test } from './upload-world';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function conf(page: Page): Locator {
  return main(page).getByRole('heading', { level: 2, name: 'Application submitted', exact: true });
}

/** The POST requests of the page to S. */
function submits(page: Page): Request[] {
  const list: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === S) list.push(request);
  });
  return list;
}

/** Clicks "Submit application" and gives the status of the answer of S. */
/** The checks of the confirmation of TC-R1-16-48. */
async function confirmation(page: Page, phone = false): Promise<void> {
  await expect(page).toHaveURL(ORIGIN + CONF);
  await expect(conf(page)).toBeFocused();
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb', exact: true }).first(),
  ).toBeVisible();
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(NAME);
  await expect(main(page).locator('.rb-strip')).toBeVisible();
  const panel = main(page).getByRole('region', { name: 'Application submitted', exact: true });
  await expect(panel.locator('dt', { hasText: 'Application number' })).toBeVisible();
  await expect(panel.locator('.rb-id')).toHaveText('WC240000001');
  await expect(
    panel.getByText('Submitted on 10 March 2024, 12:00 pm', { exact: true }),
  ).toBeVisible();
  const pay = panel.getByRole('button', { name: 'Pay the fee', exact: true });
  await expect(pay).toHaveAttribute('aria-disabled', 'true');
  await expect(pay).toHaveAccessibleDescription('Payment is not open yet.');
  await expect(panel.getByText('Payment is not open yet.', { exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('R1-18');
  const banner = page.getByRole('banner');
  // On a phone the menu links are behind the button "Menu".
  if (phone) await banner.getByRole('button', { name: 'Menu', exact: true }).click();
  for (const name of ['Dashboard', 'My applications', 'Admit cards']) {
    await expect(banner.getByRole('link', { name, exact: true }).first(), name).toBeVisible();
  }
}

/** The 5 steps of the stepper (at 390 px the list opens first). */
async function allCompleted(page: Page, phone: boolean): Promise<void> {
  if (phone) {
    const button = stepper(page).getByRole('button', { name: 'All steps' });
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
  }
  const items = stepper(page).locator('ol > li');
  await expect(items).toHaveCount(5);
  for (const index of [0, 1, 2, 3, 4]) {
    await expect(items.nth(index).locator('.rb-hstep-state'), String(index)).toHaveText(
      'Completed',
    );
    await expect(items.nth(index).locator('a'), String(index)).toHaveCount(0);
  }
}

/** The phone checks of TC-R1-16-49 on the page of now. */
async function phoneChecks(page: Page, label: string): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(390);
  expect(await page.evaluate(findReflowProblems, 390), label).toEqual([]);
  await expect(
    stepper(page).getByText('Step 5 of 5: Preview and submit', { exact: true }),
    label,
  ).toBeVisible();
  for (const image of await main(page).locator('img').all()) {
    await expect(image).toBeVisible();
    expect((await boxOf(image)).right, label).toBeLessThanOrEqual(390);
  }
}

test.describe('the final submit', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-16-46 no page without a session', async ({
    page,
    playwright,
    drives,
    apply,
    upload,
  }) => {
    await submitted(page, drives, apply, upload);
    const anonymous = await playwright.request.newContext({ baseURL: ORIGIN });
    try {
      for (const path of [PREVIEW, CONF]) {
        const res = await anonymous.get(path, { maxRedirects: 0 });
        expect(res.status(), path).toBeGreaterThanOrEqual(300);
        expect(res.status(), path).toBeLessThanOrEqual(399);
        const location = new URL(res.headers().location ?? '', ORIGIN);
        expect(`${location.pathname}${location.search}`, path).toBe(
          '/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply',
        );
        // The redirect has the frame of the page: the footer holds the address of the board
        // ("Salt Lake City, Kolkata 700091"), which is not a value of the candidate.
        const body = (await res.text()).replaceAll('Salt Lake City, Kolkata 700091', '');
        for (const word of ['WC240000001', 'ANANYA', 'Kolkata', '1995']) {
          expect(body.includes(word), `${path} ${word}`).toBe(false);
        }
      }
    } finally {
      await anonymous.dispose();
    }
  });

  test('TC-R1-16-48 full flow at 1280 px', async ({ page, drives, apply, upload }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    const posts = submits(page);
    await fillPreview(page, 'Kolkata');
    expect(await submitAndWait(page)).toBe(200);
    await confirmation(page);
    await allCompleted(page, false);
    expect(posts).toHaveLength(1);
  });

  test('TC-R1-16-49 full flow on a phone', async ({ page, drives, apply, upload }) => {
    await draftD4(page, drives, apply, upload);
    await page.setViewportSize(V390);
    await openPreview(page);
    await phoneChecks(page, 'preview');
    const targets = [
      ...(await stepCard(page).locator('label.rb-choice').all()),
      submitButton(page),
    ];
    for (const target of targets) {
      const box = await boxOf(target);
      expect(box.width, (await target.textContent()) ?? '').toBeGreaterThanOrEqual(44);
      expect(box.height, (await target.textContent()) ?? '').toBeGreaterThanOrEqual(44);
    }
    const posts = submits(page);
    await fillPreview(page, 'Kolkata');
    expect(await submitAndWait(page)).toBe(200);
    await confirmation(page, true);
    await page.keyboard.press('Escape');
    await phoneChecks(page, 'confirmation');
    await allCompleted(page, true);
    expect(posts).toHaveLength(1);
  });

  test('TC-R1-16-50 the form is read-only after the submit', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await submitted(page, drives, apply, upload);
    for (const path of [
      W,
      `${W}?section=personal`,
      `${W}?section=service`,
      `${W}?section=uploads`,
      PREVIEW,
    ]) {
      await page.goto(path);
      const m = main(page);
      await expect(m.getByText('WC240000001', { exact: true }), path).toBeVisible();
      await expect(m.locator('input[name], select[name], textarea[name]'), path).toHaveCount(0);
      for (const name of ['Save and continue', 'Submit application', 'Choose file', 'Replace']) {
        await expect(m.getByRole('button', { name }), `${path} ${name}`).toHaveCount(0);
      }
      await expect(m.getByRole('link', { name: /^Edit\b/ }), path).toHaveCount(0);
      await expect(m.getByRole('checkbox'), path).toHaveCount(0);
      for (const text of ['Home Guard', 'Kolkata']) {
        await expect(m.getByText(text, { exact: true }).first(), `${path} ${text}`).toBeVisible();
      }
      // The saved service_years: the dd of the row "Service: years" of the read-only answers (not
      // a mark of the stepper).
      const years = m
        .locator('.rb-review-row')
        .filter({ has: page.locator('dt', { hasText: /^Service: years$/ }) });
      await expect(years, path).toHaveCount(1);
      await expect(years.locator('dd'), path).toHaveText('3');
    }
  });

  test('TC-R1-16-51 a server refusal on the page; D5 profile link', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    const input = await draftD4(page, drives, apply, upload);
    await openPreview(page);
    await fillPreview(page, 'Kolkata');
    await removeAddress(input.mobile);
    expect(await submitAndWait(page)).toBe(409);
    const notice = main(page).locator('div#rb-submit-notice');
    await expect(notice).toBeFocused();
    await expect(notice).toHaveAttribute('tabindex', '-1');
    // The focus reads the notice; no role="alert" inside it reads it a second time (a11y review
    // nit 6), and the notice has the space under it of a notice in a step card.
    await expect(notice.getByRole('alert')).toHaveCount(0);
    await expect(notice).toContainText(
      'Complete your profile before you submit. Missing: Address.',
    );
    await expect(notice.getByRole('link', { name: 'Edit profile', exact: true })).toHaveAttribute(
      'href',
      '/profile',
    );
    expect(await notice.evaluate((element) => getComputedStyle(element).marginBottom)).toBe('12px');
    await expect(page).toHaveTitle(/^Error: Preview and submit/);
    for (const box of await checkboxes(page).all()) await expect(box).toBeChecked();
    await expect(main(page).locator('#preview-declaration')).toBeChecked();
    await expect(main(page).locator('#preview-place')).toHaveValue('Kolkata');
    await expect(page).toHaveURL(ORIGIN + PREVIEW);
    await expect(main(page).getByText('WC240000001')).toHaveCount(0);
    // The notice holds no status number and no code (review nit: only the text of the notice).
    const text = await notice.innerText();
    expect(text).not.toContain('409');
    expect(text).not.toContain('profile_incomplete');
  });

  test('TC-R1-16-36 the profile changes between the preview and the submit', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    // (a) The name of the account changes after the preview was read (the support desk).
    const input = await draftD4(page, drives, apply, upload);
    await openPreview(page);
    await fillPreview(page, 'Kolkata');
    await setAccountName(input.mobile, 'ANANYA MONDAL DAS');
    expect(await submitAndWait(page)).toBe(409);
    // The preview loads the new values: the heading takes the focus, the live region reads the
    // message, no box is ticked, and the first box shows the new name.
    const message =
      'Your profile changed after this page was opened. We loaded the latest details. Check them and tick the boxes again.';
    await expect(page.locator('#rb-apply-live')).toHaveText(message);
    await expect(main(page).locator('#rb-apply-section-title')).toBeFocused();
    await expect(page).toHaveURL(ORIGIN + PREVIEW);
    await expect(checkboxes(page).first()).toBeVisible();
    for (const box of await checkboxes(page).all()) await expect(box).not.toBeChecked();
    await expect(main(page).locator('#preview-checklist label').first()).toHaveText(
      'My name is ANANYA MONDAL DAS',
    );
    // The message is also visible text above the answers (review round 2 fix 1); the focus
    // stays on the heading.
    await expect(main(page).locator('#rb-submit-notice')).toBeVisible();
    await expect(main(page).locator('#rb-submit-notice')).toHaveText(message);
    await expect(main(page).locator('#rb-apply-section-title')).toBeFocused();
    expect(await applicationRows()).toHaveLength(0);
    // The candidate ticks again: the submit goes through with the new name.
    await fillPreview(page, 'Kolkata');
    expect(await submitAndWait(page)).toBe(200);
    await expect(page).toHaveURL(ORIGIN + CONF);
    const rows = await applicationRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe('ANANYA MONDAL DAS');
  });

  test('TC-R1-16-36 the profile changes in another tab through the profile API', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    await fillPreview(page, 'Kolkata');
    // The category of the profile changes in another tab: the category box of the preview is old.
    await changePersonalByApi(page, { category: 'OBC' });
    expect(await submitAndWait(page)).toBe(409);
    await expect(page.locator('#rb-apply-live')).toHaveText(
      'Your profile changed after this page was opened. We loaded the latest details. Check them and tick the boxes again.',
    );
    // The personal step now differs from the profile: the page shows that step, with the focus on
    // its heading.
    await expect(main(page).locator('#rb-apply-section-title')).toBeFocused();
    await expect(main(page).locator('#rb-apply-section-title')).toHaveText(/Personal/);
    expect(await applicationRows()).toHaveLength(0);
  });

  test('TC-R1-16-52 double press of Submit application', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    await fillPreview(page, 'Kolkata');
    const posts = submits(page);
    const answer = page.waitForResponse(
      (response) => new URL(response.url()).pathname === S && response.status() === 200,
    );
    await submitButton(page).dblclick();
    await answer;
    await expect(page).toHaveURL(ORIGIN + CONF);
    await expect(conf(page)).toBeFocused();
    expect(await visibleCount(page, 'WC240000001')).toBe(1);
    expect(posts).toHaveLength(1);
    expect(await applicationRows()).toHaveLength(1);
  });

  test('TC-R1-16-53 second tab submits after the first', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    const other = await context.newPage();
    await other.setViewportSize(V1280);
    for (const tab of [page, other]) {
      // A tab in the back runs its timers slowly: the tab of the step comes to the front.
      await tab.bringToFront();
      await openPreview(tab);
      await fillPreview(tab, 'Kolkata');
    }
    await page.bringToFront();
    expect(await submitAndWait(page)).toBe(200);
    await expect(page).toHaveURL(ORIGIN + CONF);
    await expect(conf(page)).toBeFocused();

    await other.bringToFront();
    expect(await submitAndWait(other)).toBe(200);
    await expect(other).toHaveURL(ORIGIN + CONF);
    await expect(conf(other)).toBeFocused();
    await expect(
      main(other).getByRole('region', { name: 'Application submitted' }).locator('.rb-id'),
    ).toHaveText('WC240000001');
    await expect(main(other).getByRole('alert')).toHaveCount(0);
    expect(await applicationRows()).toHaveLength(1);
  });

  test('TC-R1-16-62 no candidate value in the browser log', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    const logs: string[] = [];
    const urls: string[] = [];
    page.on('console', (message) => logs.push(message.text()));
    page.on('pageerror', (error) => logs.push(`${error.name} ${error.message}`));
    page.on('request', (request) => urls.push(request.url()));

    // The flow of TC-R1-16-48.
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    await fillPreview(page, 'Kolkata');
    expect(await submitAndWait(page)).toBe(200);
    await expect(conf(page)).toBeFocused();
    await expect(
      main(page).getByRole('region', { name: 'Application submitted' }).locator('.rb-id'),
    ).toHaveText('WC240000001');

    // The flow of TC-R1-16-51 with a new account.
    const input = await draftD4(page, drives, apply, upload);
    await openPreview(page);
    await fillPreview(page, 'Kolkata');
    await removeAddress(input.mobile);
    expect(await submitAndWait(page)).toBe(409);
    await expect(main(page).locator('div#rb-submit-notice')).toBeFocused();

    for (const word of ['ANANYA', '15 June 1995', '1995-06-15', 'Kolkata', 'WC240000001']) {
      expect(
        logs.filter((text) => text.includes(word)),
        word,
      ).toEqual([]);
    }
    for (const url of urls) {
      if (url.startsWith('data:') || url.startsWith('blob:')) continue;
      expect([ORIGIN, FILES_ORIGIN], url).toContain(new URL(url).origin);
    }
  });
});
