// The application page in the browser (R1-14): the start of a draft from the drive list (the page
// only reads; the button sends the POST, L11), the redirect with no session, the states with no
// form, and no draft from a prefetch or a repeated open.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { allowAxeTime } from '../../helpers';
import { ORIGIN } from '../world';
import { DBW, P1, P2, T1, expect, test } from './apply-world';

const NAME = 'WBP Constable / Lady Constable 2024';
const PAGE = '/drives/wbp_cons_2024/apply';
// The clock of TC-R1-14-62 (b): after the last date of wbp_cons_2024.
const AFTER_CLOSE = '2024-04-06T06:30:00.000Z';

// The 5 values of the profile of P1 in the section "Personal details" (TC-R1-14-55).
const PROFILE_VALUES: readonly (readonly [string, string])[] = [
  ['Date of birth', '15 June 1995'],
  ['Gender', 'Male'],
  ['Category', 'General'],
  ['State of domicile', 'West Bengal'],
  ['Economically weaker section', 'No'],
];

function card(page: Page) {
  return page.locator('main article').filter({ hasText: NAME });
}

test.describe('the start of an application', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-14-55 the start from the drive list and the values from the profile', async ({
    page,
    drives,
    apply,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await drives.cand(page, P1);
    await page.goto('/drives');
    await card(page)
      .getByRole('link', { name: /Start application/ })
      .click();
    await expect(page).toHaveURL(`${ORIGIN}${PAGE}`);
    // The start panel: the page made no draft.
    expect((await apply.draftCounts()).drafts).toBe(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NAME);
    await page.getByRole('button', { name: 'Start application' }).click();

    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 2, name: 'Personal details' })).toBeVisible();
    // The focus is on the heading of the section (the button of the start is gone).
    await expect(main.getByRole('heading', { level: 2, name: 'Personal details' })).toBeFocused();
    // Layout A (§6.2 item 4): a value of the profile is a read-only field (a group named by its
    // label), not a text box; it has no hint "From your profile.".
    for (const [label, value] of PROFILE_VALUES) {
      const field = main.getByRole('group', { name: label, exact: true });
      await expect(field, label).toContainText(value);
      await expect(main.getByRole('textbox', { name: label, exact: true }), label).toHaveCount(0);
    }
    await expect(main.getByText('From your profile.')).toHaveCount(0);
    await expect(main.getByRole('link', { name: 'Edit profile' })).toHaveAttribute(
      'href',
      '/profile',
    );
    const steps = page.getByRole('navigation', { name: 'Application steps', exact: true });
    await expect(steps.locator('.rb-hstep-name')).toHaveText([
      'Personal details',
      'Service',
      'Education',
      'Photo, signature and documents',
      'Preview and submit',
    ]);
    // The summary values are in the strip of the application (§6.2 item 2); NAME is the h1.
    const summary = page.locator('main .rb-strip');
    for (const value of ['CONLADYCON24', 'General', '₹170', '5 April 2024, 11:59 pm']) {
      await expect(summary, value).toContainText(value);
    }
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NAME);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page).toHaveTitle(/^Personal details/);
    allowAxeTime();
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations).toStrictEqual([]);
    expect((await apply.draftCounts()).drafts).toBe(1);
  });

  test('TC-R1-14-61 no session goes to the log-in page and back', async ({
    page,
    browser,
    drives,
  }) => {
    // (b) in a context of its own with no cookie.
    const other = await browser.newContext({ baseURL: ORIGIN });
    const bnPage = await other.newPage();
    await bnPage.goto(`/bn${PAGE}`);
    await expect(bnPage).toHaveURL(
      `${ORIGIN}/bn/log-in?returnTo=%2Fbn%2Fdrives%2Fwbp_cons_2024%2Fapply`,
    );
    for (const path of [PAGE, `/bn${PAGE}`]) {
      const answer = await other.request.get(path, { maxRedirects: 0 });
      expect(answer.status(), path).toBeGreaterThanOrEqual(300);
      expect(answer.status(), path).toBeLessThan(400);
      const body = await answer.text();
      for (const word of ['Constable', 'কনস্টেবল', 'Date of birth', 'CONLADYCON24']) {
        expect(body, `${path} ${word}`).not.toContain(word);
      }
    }
    // The account of P1, made in a context of its own.
    const setup = await browser.newContext({ baseURL: ORIGIN });
    const input = await drives.cand(await setup.newPage(), P1);
    await setup.close();
    await other.close();

    // (a)
    await page.goto(PAGE);
    await expect(page).toHaveURL(`${ORIGIN}/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply`);
    await expect(page.locator('main')).not.toContainText('Constable');
    await page.locator('#login').fill(input.mobile);
    await page.locator('#password').fill(input.password);
    await page.locator('main button[type="submit"]').click();
    await expect(page).toHaveURL(`${ORIGIN}${PAGE}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NAME);
  });

  test('TC-R1-14-62 (a) a candidate who cannot apply sees the rule and no form', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, P2);
    await page.goto(PAGE);
    const main = page.getByRole('main');
    await expect(main.getByText('You cannot apply to this advertisement.')).toBeVisible();
    const row = main
      .locator('tbody tr')
      .filter({ has: page.locator('.rb-badge', { hasText: 'Does not meet the rule' }) });
    await expect(row.locator('th')).toContainText('State of domicile');
    await expect(main.locator('form')).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Start application' })).toHaveCount(0);
    expect(await main.innerText()).not.toContain('domicile_ur');
    expect((await apply.draftCounts()).drafts).toBe(0);
  });

  test('TC-R1-14-62 (b) after the last date the saved values show with no save', async ({
    page,
    world,
    drives,
    apply,
  }) => {
    const input = await drives.cand(page, P1);
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
    await drives.setClock(AFTER_CLOSE);
    await world.logIn(page, input);
    await page.goto(PAGE);
    const main = page.getByRole('main');
    await expect(
      main.getByText('Applications for this drive closed on 5 April 2024, 11:59 pm.'),
    ).toBeVisible();
    for (const [, value] of PROFILE_VALUES) await expect(main).toContainText(value);
    await expect(main.getByRole('button', { name: 'Save and continue' })).toHaveCount(0);
    await expect(main.locator('form')).toHaveCount(0);
    await expect(main.locator('input')).toHaveCount(0);
  });

  test('TC-R1-14-62 (c) an unknown drive gives the page not found', async ({ page, drives }) => {
    await drives.cand(page, P1);
    const answer = await page.goto('/drives/zz_unknown_2024/apply');
    expect(answer?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    const text = await page.locator('main').innerText();
    for (const word of ['drive_not_found', 'Error', 'error', 'zz_unknown_2024', 'stack']) {
      expect(text, word).not.toContain(word);
    }
  });

  test('TC-R1-14-62 (d) a drive that is not open shows the notice and no form', async ({
    page,
    drives,
  }) => {
    await drives.cand(page, P1);
    await page.goto('/drives/kp_si_2023/apply');
    const main = page.getByRole('main');
    await expect(main.getByText('This drive is not open for applications.')).toBeVisible();
    await expect(main.locator('form')).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Start application' })).toHaveCount(0);
  });

  test('TC-R1-14-63 no draft from a prefetch or a repeated open; 1 draft from 1 press', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, P1);
    const before = await apply.draftCounts();
    expect(before.drafts).toBe(0);
    const startedBefore = (await apply.driveEvents('application.draft_started')).length;

    // (a) The pointer over the link of the drive list.
    await page.goto('/drives');
    await card(page)
      .getByRole('link', { name: /Start application/ })
      .hover();
    await page.waitForLoadState('networkidle');
    expect(await apply.draftCounts()).toStrictEqual(before);

    // (b) The page only reads: an open does not start a draft.
    await page.goto(PAGE);
    await expect(page.getByRole('button', { name: 'Start application' })).toBeVisible();
    expect(await apply.draftCounts()).toStrictEqual(before);

    await page.getByRole('button', { name: 'Start application' }).click();
    await expect(
      page.getByRole('main').getByRole('heading', { level: 2, name: 'Personal details' }),
    ).toBeVisible();
    for (let i = 0; i < 3; i += 1) {
      await page.goto(PAGE);
      await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible();
    }
    await page.reload();
    await expect(page.getByRole('button', { name: 'Start application' })).toHaveCount(0);

    const after = await apply.draftCounts(DBW);
    expect(after.drafts).toBe(1);
    expect(after.events).toBe(before.events + 1);
    const started = await apply.driveEvents('application.draft_started');
    expect(started).toHaveLength(startedBefore + 1);
  });
});
