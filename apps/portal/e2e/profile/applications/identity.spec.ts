// R1-152 in the browser: the name and the date of birth change until the first submitted application
// (TC-24), the preview of the profile (TC-37) and the exam year of the profile in the form (TC-52).
// Invented candidates only.
import type { BrowserContext, Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { allowAxeTime, axeViolations, setDisplayCookies, THEMES, V1280, V390 } from '../../helpers';
import { SI, bothFiles, putProfileSection, submitByRequest } from '../drives/submit-world';
import { rowValue } from '../page-helpers';
import { EDU3, LANG1, ORIGIN } from '../world';
import { P1, T1, expect, test } from './applications-world';

const FORM = `/drives/${SI}/apply`;
const LOCKED =
  'You cannot change your name and date of birth, because you submitted an application.';

/** No axe fault and no text or box outside the page, at 390 px and 1280 px in the 3 themes. */
async function checkLook(page: Page, context: BrowserContext, name: string): Promise<void> {
  for (const theme of THEMES) {
    await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
    for (const size of [V390, V1280]) {
      await page.setViewportSize(size);
      await page.reload();
      for (const button of await page.locator('main button.rb-btn-primary').all()) {
        await expect(button).toBeEnabled();
      }
      await page.evaluate(() =>
        Promise.allSettled(document.getAnimations().map((animation) => animation.finished)),
      );
      const where = `${name} ${theme} ${String(size.width)}`;
      expect(await axeViolations(page), where).toEqual([]);
      expect(await page.evaluate(findReflowProblems, size.width), where).toEqual([]);
      if (process.env.PRB_SHOTS !== undefined) {
        await page.screenshot({
          path: `${process.env.PRB_SHOTS}/${name}-${theme}-${String(size.width)}.png`,
          fullPage: true,
        });
      }
    }
  }
  await setDisplayCookies(context, { theme: 'light', size: '100' }, ORIGIN);
}

/** "Save" when the page is ready, until the URL has the text. */
async function save(page: Page, url: RegExp): Promise<void> {
  const button = page.getByRole('button', { name: 'Save', exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page).toHaveURL(url);
}

test('TC-R1-152-24 the name and the date change with a draft, and not after the submit', async ({
  page,
  context,
  drives,
  apply,
  upload,
  apps,
}) => {
  allowAxeTime();
  test.setTimeout(240_000);
  await drives.seedD4();
  await drives.setClock(T1);
  await drives.cand(page, P1);
  expect((await apply.draft(page, SI)).status()).toBe(201);

  await page.goto('/profile?edit=personal#personal');
  await checkLook(page, context, 'identity-form');
  await page.locator('#name').fill('ANANYA ROY');
  await page.locator('#dateOfBirth-day').fill('16');
  await save(page, /\?saved=personal/);
  await expect(rowValue(page, 'personal', "Candidate's name")).toContainText('ANANYA ROY');
  await expect(rowValue(page, 'personal', 'Date of birth')).toHaveText('16 June 1995');

  // The draft has the new date of birth.
  await page.goto(`${FORM}?section=personal`);
  await expect(page.locator('main')).toContainText('16 June 1995');
  const sections: [string, Record<string, unknown>][] = [
    ['personal', {}],
    ['department', { departmental: false }],
    ['post', { post_option: 'UB', paper_language: 'BN' }],
    ['education', {}],
  ];
  for (const [index, [section, values]] of sections.entries()) {
    const saved = await apply.save(page, section, index + 1, values, SI);
    expect(saved.status(), `${section}: ${await saved.text()}`).toBe(200);
  }
  await bothFiles(page, upload, SI);
  await submitByRequest(page, SI);
  // The submitted application has the new values.
  const stored = await page.request.get(`/candidate/v1/drives/${SI}/application`);
  expect(await stored.json()).toMatchObject({
    applicant: { name: 'ANANYA ROY' },
    profile: { personal: { dateOfBirth: '1995-06-16' } },
  });

  // The list of the applications is late: the server refuses, and the other answers stay.
  await page.goto('/profile?edit=personal#personal');
  await page.locator('#name').fill('ANANYA DAS');
  await page.locator('#motherName').fill('MITA ROY');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Save again.');
  await expect(page.locator('#name')).toHaveCount(0);
  await expect(page.locator('#motherName')).toHaveValue('MITA ROY');

  await apps.copy();
  await page.goto('/profile?edit=personal#personal');
  await expect(page.getByText(LOCKED, { exact: true })).toBeVisible();
  await expect(page.locator('#name, [name^="dateOfBirth"]')).toHaveCount(0);
  await expect(page.locator('main')).toContainText('ANANYA ROY');
  await checkLook(page, context, 'identity-locked');
});

test('TC-R1-152-37 the last section opens the preview; Change, and the confirmation', async ({
  page,
  context,
  drives,
}) => {
  allowAxeTime();
  test.setTimeout(240_000);
  await drives.seedD4();
  await drives.setClock(T1);
  await drives.cand(page, { ...P1, sections: ['personal', 'address', 'education'] });

  // Not complete: the section to complete, and no button.
  await page.goto('/profile');
  await page.getByRole('link', { name: 'See all your details on one page', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/profile/preview`);
  const missing = page.locator('main .rb-notice').getByRole('link');
  await expect(missing).toHaveText(['Language']);
  await expect(page.locator('main button')).toHaveCount(0);
  await checkLook(page, context, 'preview-missing');
  await missing.click();

  for (const { language, ability } of LANG1) {
    await page.locator(`input[name="ability-${language}"][value="${ability}"]`).check();
  }
  await save(page, /\/profile\/preview\?saved=languages$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your details');
  await expect(page.getByRole('status')).toHaveText('Language saved.');
  await checkLook(page, context, 'preview');

  // Change 1 value and come back.
  await page
    .locator('#personal')
    .getByRole('link', { name: /^Change/ })
    .click();
  await expect(page).toHaveURL(/\/profile\?edit=personal#personal$/);
  await page.locator('#motherName').fill('MITA ROY');
  await save(page, /\/profile\?saved=personal#personal$/);
  await page.getByRole('link', { name: 'See all your details on one page', exact: true }).click();
  await expect(rowValue(page, 'personal', "Mother's name")).toHaveText('MITA ROY');

  const confirm = page.getByRole('button', { name: 'My details are correct', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(confirm).toHaveCount(0);
  await expect(page.locator('main :focus')).toContainText('Your details are ready.');
  for (const size of [V390, V1280]) {
    await page.setViewportSize(size);
    expect(await axeViolations(page), 'confirmed').toEqual([]);
    expect(await page.evaluate(findReflowProblems, size.width), 'confirmed').toEqual([]);
  }
  await page.getByRole('link', { name: 'See the advertisements', exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/drives`);
});

test('TC-R1-152-52 the year of the profile: missing, then added, then the next step', async ({
  page,
  context,
  drives,
  apply,
}) => {
  allowAxeTime();
  test.setTimeout(240_000);
  await drives.seedD4();
  await drives.setClock(T1);
  await drives.cand(page, P1);
  await putProfileSection(page, 'education', () => ({ items: EDU3.slice(1) }));
  expect((await apply.draft(page, 'wbp_cons_2024')).status()).toBe(201);
  const step = '/drives/wbp_cons_2024/apply?section=education';
  await page.goto(step);
  const year = page.locator('#class_x_year');
  await expect(year).toContainText('Not in your profile');
  await expect(year).toContainText('Madhyamik');
  await expect(page.locator('main input[name$="_year"]')).toHaveCount(0);
  await checkLook(page, context, 'year-missing');

  // The step does not go on, and the error leads to the year.
  await page.locator('input[name="hs_passed"][value="true"]').check();
  await expect(page.locator('#hs_year')).toContainText('2013');
  const go = page.getByRole('button', { name: 'Save and continue' });
  await go.click();
  await expect(page.locator('main .rb-errsum a')).toHaveAttribute('href', '#class_x_year');
  expect(await axeViolations(page), 'error').toEqual([]);

  await year.getByRole('link').click();
  await expect(page).toHaveURL(/\/profile\?edit=education#education$/);
  await page.getByRole('button', { name: 'Add a qualification' }).click();
  const added = page.getByRole('group', { name: 'Qualification 3' });
  await added.getByLabel('Level').selectOption('madhyamik');
  await added.getByLabel('Board').fill('Example Board');
  await added.getByLabel('Year').fill('2011');
  await added.getByLabel('Percentage of marks').fill('60');
  await save(page, /saved=education/);

  await page.goto(step);
  await expect(year).toContainText('2011');
  await checkLook(page, context, 'year');
  await page.locator('input[name="hs_passed"][value="true"]').check();
  await expect(go).toBeEnabled();
  await go.click();
  await expect(page).not.toHaveURL(/section=education/);
  await expect(page.locator('main .rb-errsum')).toHaveCount(0);
});
