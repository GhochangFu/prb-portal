// R1-96: the candidate flow in the browser from the sign-up to the submitted application, with no
// CSP message in the browser console (TC-R1-96-43; plan Task 9). The values are invented.
import type { Locator, Page } from '@playwright/test';
import { logInOnPage, signUpToStep3 } from '../../account/flows';
import { N1 } from '../../account/support';
import { collectCspMessages } from '../../helpers';
import { ORIGIN } from '../world';
import { EDUCATION, NAME, W, fillService, stepCard } from './layout-world';
import { closeRules, declarationBox, openRules } from './legacy-world';
import { CONF, fillPreview, submitAndWait } from './submit-world';
import { P1, T1, expect, pngFile, test } from './upload-world';

function main(page: Page): Locator {
  return page.getByRole('main');
}

async function next(page: Page): Promise<void> {
  await main(page).getByRole('button', { name: 'Save and continue', exact: true }).click();
}

async function heading(page: Page, name: string): Promise<void> {
  await expect(main(page).getByRole('heading', { level: 2, name, exact: true })).toBeFocused();
}

/** The marked item of the main menu (TC-R1-96-52): its text and the value of aria-current. */
async function expectTab(page: Page, name: string, value: 'page' | 'true'): Promise<void> {
  const current = page.getByRole('navigation', { name: 'Main' }).locator('[aria-current]');
  await expect(current).toHaveText([name]);
  await expect(current).toHaveAttribute('aria-current', value);
  // The white tab of the orange menu bar.
  await expect(current).toHaveCSS('background-color', 'rgb(255, 255, 255)');
}

/** Selects a picture, crops it and ticks the declaration of the upload card. */
async function picture(
  page: Page,
  kind: 'photo' | 'signature',
  title: string,
  use: string,
  w: number,
  h: number,
): Promise<void> {
  const card = page
    .locator('.rb-upload')
    .filter({ has: page.locator('.rb-upload-title', { hasText: title }) });
  await card.locator('input[type="file"]').setInputFiles(pngFile(w, h));
  await page.getByRole('dialog').getByRole('button', { name: use, exact: true }).click();
  await expect(card).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
  await openRules(page, kind);
  await closeRules(page);
  const answer = page.waitForResponse((res) => res.url().includes(`/declarations/${kind}`));
  await declarationBox(page, kind).check();
  expect((await answer).status()).toBe(200);
}

test('TC-R1-96-43 TC-R1-96-52 the candidate flow has no CSP message and the correct menu item', async ({
  page,
  drives,
  world,
}) => {
  test.setTimeout(240_000);
  await drives.setClock(T1);
  await drives.seedD4();
  const csp = collectCspMessages(page);

  // Sign up.
  await signUpToStep3(page, world, N1);
  for (const box of await main(page).locator('input[type="password"]').all())
    await box.fill(N1.password);
  await main(page).getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/sign-up/done`);

  // Log in, as a person with a complete profile.
  const person = await drives.cand(page, P1);
  await page.context().clearCookies();
  await page.goto('/log-in');
  await logInOnPage(page, person.mobile, person.password);
  await expect(page).toHaveURL(`${ORIGIN}/profile`);

  // Profile edit.
  await page.goto('/profile?edit=personal');
  await page.locator('#motherName').fill('RINA MONDAL');
  await main(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#personal')).toContainText('RINA MONDAL');
  await expectTab(page, 'Profile', 'page');

  // Start an application.
  await page.goto('/drives');
  await expectTab(page, 'Advertisements', 'page');
  const drive = page.locator('main article').filter({ hasText: NAME });
  await drive.getByRole('link', { name: /Start application/ }).click();
  await expect(page).toHaveURL(ORIGIN + W);
  await expectTab(page, 'Advertisements', 'true');
  await main(page).getByRole('button', { name: 'Start application', exact: true }).click();

  // The steps with fields.
  await expect(stepCard(page)).toBeVisible();
  await next(page);
  await heading(page, 'Service');
  await fillService(page);
  await next(page);
  await heading(page, 'Education');
  await page.locator('#class_x_year').fill(String(EDUCATION.class_x_year));
  await main(page)
    .getByRole('group', { name: 'Higher Secondary passed', exact: true })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await page.locator('#hs_year').fill(String(EDUCATION.hs_year));
  await page.locator('#graduation_year').fill(String(EDUCATION.graduation_year));
  await next(page);

  // The documents.
  await heading(page, 'Photo, signature and documents');
  await expectTab(page, 'Advertisements', 'true');
  await picture(page, 'photo', 'Photograph', 'Use this photo', 1000, 1000);
  await picture(page, 'signature', 'Signature', 'Use this signature', 1400, 400);
  await next(page);

  // The preview and the submit.
  await fillPreview(page);
  await expectTab(page, 'Advertisements', 'true');
  expect(await submitAndWait(page)).toBe(200);
  await expect(page).toHaveURL(ORIGIN + CONF);
  await heading(page, 'Application submitted');
  await expectTab(page, 'My applications', 'true');
  expect(csp).toEqual([]);
});
