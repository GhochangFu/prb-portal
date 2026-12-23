// The dashboard with its data (R1-97 Task B3): the next action, the 4 tiles, the applications and
// the dates, with real requests to the candidate group. The clocks are those of the test-case file.
// Project `profile` (needs the services). The test data is synthetic.
import type { Locator, Page } from '@playwright/test';
import { logInOnPage } from '../../account/flows';
import { V1280 } from '../../helpers';
import { NAMES, P1, T1, withRows } from '../applications/applications-world';
import { DE, E1, E_AFTER, E_MID, E_NAME, WE, expect, test } from '../drives/edit-world';
import { draftD2 } from '../drives/layout-world';
import { emptyA2, oldA1 } from '../layout-a/world-a';
import { ADDR1, EDU1, LANG1, ORIGIN, PERS1, addressBody } from '../world';
import { ADMIT_EMPTY, clickUntil, loaded } from './screens-world';

const C0 = '2025-01-01T06:30:00.000Z';
const C0U = '2024-02-20T06:30:00.000Z';
const LAST_MINUTE = '2024-03-29T18:29:30.000Z';
const END = '2024-03-29T18:30:00.000Z';

function band(page: Page): Locator {
  return page.locator('main .rb-dash-next');
}

function tiles(page: Page): Locator {
  return page.locator('main ul.rb-dash > li > a.rb-dash-card');
}

/** The row of an application in the list. */
function rowOf(page: Page, name: string): Locator {
  return page.locator('main table.rb-dash-apps tbody tr').filter({ hasText: name });
}

/** Opens the page. It has 1 next action, directly after the title, and no other primary button. */
async function open(page: Page, path = '/dashboard'): Promise<void> {
  expect((await page.goto(path))?.status()).toBe(200);
  await loaded(page);
  await expect(page.locator('main .rb-pagehead + .rb-dash-next')).toHaveCount(1);
  await expect(band(page).getByRole('link')).toHaveCount(1);
  await expect(page.locator('main .rb-btn-primary')).toHaveCount(1);
}

test.describe('the dashboard with its data', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-97-43 no session, or an expired session', async ({ page, browser, drives }) => {
    const input = await drives.cand(page, P1);
    await open(page);
    // 2 days later the session is not valid.
    await drives.setClock('2024-03-12T06:30:00.000Z');
    const none = await browser.newContext({ baseURL: ORIGIN });
    try {
      for (const [label, request] of [
        ['no session', none.request],
        ['expired', page.request],
      ] as const) {
        for (const [path, location] of [
          ['/dashboard', '/log-in?returnTo=%2Fdashboard'],
          ['/bn/dashboard', '/bn/log-in?returnTo=%2Fbn%2Fdashboard'],
        ] as const) {
          const answer = await request.get(path, { maxRedirects: 0 });
          expect(answer.status(), `${label} ${path}`).toBe(307);
          expect(answer.headers().location, `${label} ${path}`).toBe(location);
          const body = await answer.text();
          for (const value of [input.name, input.mobile, input.email, 'rb-dash', 'WBPRB2']) {
            expect(body, `${label} ${path} ${value}`).not.toContain(value);
          }
        }
      }
    } finally {
      await none.close();
    }
    await page.goto('/dashboard');
    await expect(page).toHaveURL(`${ORIGIN}/log-in?returnTo=%2Fdashboard`);
    await logInOnPage(page, input.mobile, input.password);
    await expect(page).toHaveURL(`${ORIGIN}/dashboard`);
    await expect(tiles(page)).toHaveCount(4);
  });

  test('TC-R1-97-44 the next action first', async ({ page, drives, apply, apps }) => {
    await draftD2(page, drives, apply);
    await apps.copy();
    await open(page);
    await expect(band(page).getByRole('heading', { level: 2 })).toHaveText(
      `Finish your ${NAMES.wbp_cons_2024} application`,
    );
    await expect(band(page)).toContainText('Next: Education');
    // 3 sections, the documents and the preview.
    await expect(band(page).locator('.rb-dash-progress')).toHaveText('2 of 5 steps');
    const next = `${ORIGIN}/drives/wbp_cons_2024/apply?section=education`;
    await clickUntil(page, band(page).getByRole('link', { name: /^Continue application/ }), next);
    await expect(page.locator('main [aria-current="step"]').first()).toContainText('Education');
  });

  test('TC-R1-97-47 an incomplete profile', async ({ page, world }) => {
    await emptyA2(page, world);
    const api = world.api(page);
    const expectProfile = async (count: string, step: string, section: string): Promise<void> => {
      await open(page);
      await expect(tiles(page).nth(1)).toHaveText(`Profile ${count} sections complete`);
      await expect(band(page).getByRole('heading')).toHaveText('Your profile is not complete');
      await expect(band(page)).toContainText(`Next: ${step}`);
      await expect(band(page).getByRole('link', { name: 'Complete your profile' })).toHaveAttribute(
        'href',
        `/profile?edit=${section}#${section}`,
      );
    };
    await expectProfile('1 of 5', 'Personal details', 'personal');
    expect((await api.put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    expect((await api.put('address', { version: 1, ...addressBody(ADDR1) })).status()).toBe(200);
    await expectProfile('3 of 5', 'Education', 'education');
    await clickUntil(
      page,
      band(page).getByRole('link'),
      `${ORIGIN}/profile?edit=education#education`,
    );
    await expect(page.locator('main #education form')).toBeVisible();

    expect((await api.put('education', { version: 2, items: EDU1 })).status()).toBe(200);
    expect((await api.put('languages', { version: 3, items: LANG1 })).status()).toBe(200);
    await open(page);
    await expect(tiles(page).nth(1)).toHaveText('Profile 5 of 5 sections complete');
    await expect(tiles(page).nth(1).locator('[data-done]')).toHaveCount(1);
    await expect(band(page).getByRole('link', { name: 'See the advertisements' })).toHaveAttribute(
      'href',
      '/drives',
    );
  });

  test('TC-R1-97-47 a pending section does not show as complete', async ({ page, world }) => {
    // The row of an old profile: each section is saved, but the later fields have no value.
    await oldA1(page, world);
    await open(page);
    await expect(tiles(page).nth(1)).toHaveText('Profile 3 of 5 sections complete');
    await expect(tiles(page).nth(1).locator('[data-done]')).toHaveCount(0);
    await expect(band(page).getByRole('link')).toHaveAttribute(
      'href',
      '/profile?edit=personal#personal',
    );
  });

  test('TC-R1-97-48 no application, no open drive', async ({ page, world, drives }) => {
    const input = await drives.cand(page, P1);
    const main = page.locator('main');
    for (const clock of [T1, C0U, C0]) {
      await drives.setClock(clock);
      await world.logIn(page, input);
      await open(page);
      await expect(
        band(page).getByRole('link', { name: 'See the advertisements' }),
      ).toHaveAttribute('href', '/drives');
      await expect(main).toContainText('You have no applications yet.');
      await expect(main.locator('table')).toHaveCount(0);
      if (clock === T1) {
        await expect(tiles(page).first()).toHaveText(
          `Last date to apply 19 days left ${NAMES.kp_cons_2024}: 29 March 2024, 11:59 pm`,
        );
        continue;
      }
      await expect(band(page).getByRole('heading')).toHaveText('No advertisement is open now.');
      await expect(tiles(page).first()).toHaveText('Last date to apply No date now');
      await expect(main).not.toContainText('Open now');
      await expect(main).not.toContainText(/\bleft\b/);
      const opening = main.locator('.rb-dash-dates > div').filter({ hasText: NAMES.kp_cons_2024 });
      if (clock === C0U) await expect(opening.locator('dt')).toHaveText('1 March 2024, 12:00 am');
      else await expect(main.locator('.rb-dash-dates')).toHaveCount(0);
    }
  });

  test('TC-R1-97-49 the 4 tiles', async ({ page, drives, apply, apps }) => {
    await withRows(page, drives, apps, P1);
    expect((await apply.draft(page, 'wbp_si_2024')).status()).toBe(201);
    await open(page);
    await expect(tiles(page)).toHaveText([
      `Last date to apply 28 days left ${NAMES.wbp_si_2024}: 7 April 2024, 11:59 pm`,
      'Profile 5 of 5 sections complete',
      'My applications 3 1 draft, 2 submitted',
      `Admit cards ${ADMIT_EMPTY.en}`,
    ]);
    await expect(page.locator('main')).not.toContainText('SMS');
    // TC-R1-97-51: the fee of kp_cons_2024 is not paid, so its last date is still a date.
    await expect(page.locator('main .rb-dash-dates > div')).toHaveText([
      `29 March 2024, 11:59 pmLast date to pay the fee: ${NAMES.kp_cons_2024}`,
      `7 April 2024, 11:59 pmLast date to apply: ${NAMES.wbp_si_2024}`,
    ]);
    await expect(rowOf(page, NAMES.kp_cons_2024)).toContainText('Payment is not open yet.');
    for (const [index, path] of [
      '/drives',
      '/profile',
      '/applications',
      '/admit-cards',
    ].entries()) {
      await open(page);
      await clickUntil(page, tiles(page).nth(index), ORIGIN + path);
    }
  });

  test('TC-R1-97-52 the last minute', async ({ page, drives, apply, apps }) => {
    await drives.setClock(LAST_MINUTE);
    await drives.cand(page, P1);
    expect((await apply.draft(page, 'kp_cons_2024')).status()).toBe(201);
    await apps.copy();
    await open(page);
    await expect(band(page).getByRole('heading')).toHaveText(
      `Finish your ${NAMES.kp_cons_2024} application`,
    );
    await expect(tiles(page).first()).toHaveText(
      `Last date to apply less than 1 minute left ${NAMES.kp_cons_2024}: 29 March 2024, 11:59 pm`,
    );

    await drives.setClock(END);
    await open(page);
    const main = page.locator('main');
    await expect(main.locator('a[href*="kp_cons_2024"]')).toHaveCount(0);
    await expect(main).not.toContainText('Continue');
    await expect(band(page)).not.toContainText(NAMES.kp_cons_2024);
    await expect(main.locator('.rb-dash-dates')).not.toContainText(NAMES.kp_cons_2024);
    await expect(rowOf(page, NAMES.kp_cons_2024)).toContainText('Draft – not submitted');
    await expect(rowOf(page, NAMES.kp_cons_2024)).not.toContainText(/open/i);
  });

  test('TC-R1-97-53 the edit link', async ({ page, edit }) => {
    test.setTimeout(120_000);
    await edit.drive(DE);
    const input = await edit.submitted(page, E1);
    await edit.copy();
    const links = page.locator('main a[href*="section=edit"]');
    await open(page);
    await expect(band(page)).toContainText(E_NAME);
    await expect(band(page).getByRole('link', { name: /^Edit the application/ })).toHaveAttribute(
      'href',
      WE(DE),
    );
    await expect(links).toHaveCount(1);
    await expect(page.locator('main .rb-dash-dates > div').first()).toHaveText(
      `8 April 2020 to 14 April 2020Edit window: ${E_NAME}`,
    );

    // After the window.
    await edit.moveTo(page, input, E_AFTER);
    await open(page);
    await expect(links).toHaveCount(0);
    await expect(rowOf(page, E_NAME)).toContainText('Submitted – complete');

    // In the window, with the 1 edit used.
    await edit.moveTo(page, input, E_MID);
    await edit.editByRequest(page, E1, { service_years: 5 });
    await edit.copy();
    await open(page);
    await expect(links).toHaveCount(0);
  });
});
