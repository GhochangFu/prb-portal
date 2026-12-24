// The edit form of the personal details (TC-R1-12-67) and a save from a second tab
// (TC-R1-12-73).
import { chooseResidenceState, recordAnswers, rowValue } from './page-helpers';
import { A1, A2, PERS1 } from './world';
import { expect, test } from './fixtures';

const CONFLICT =
  'Your profile changed in another window. Your changes are not saved. Reload the page to see the new details.';

test.describe('the edit form of the personal details', () => {
  test('TC-R1-12-67 the personal form saves, shows the status and writes 1 audit event', async ({
    page,
    world,
  }) => {
    const account = await world.seedAccount(A2);
    await world.logIn(page, A2);
    await page.goto('/profile');
    await page.getByRole('link', { name: 'Edit personal details', exact: true }).click();
    await expect(page).toHaveURL(/\?edit=personal#personal$/);

    const form = page.locator('form');
    await expect(form.getByText('SK. RAHAMAN')).toBeVisible();
    await expect(form.getByText('31 January 1999', { exact: true })).toBeVisible();
    // R1-78 P11: the 2 values are a group with a name (ReadOnlyField), still with no input.
    await expect(form.getByRole('textbox', { name: "Candidate's name" })).toHaveCount(0);
    await expect(form.getByRole('textbox', { name: 'Date of birth' })).toHaveCount(0);
    await expect(form.locator('input[name="name"], input[name="dateOfBirth"]')).toHaveCount(0);

    const answers = recordAnswers(page);
    await chooseResidenceState(page);
    await page.getByLabel("Father's name").fill('Abdul  Karim');
    await page.getByLabel("Mother's name").fill('রহিমা বিবি');
    await page.getByLabel('Gender').selectOption({ label: 'Male' });
    await page.getByLabel('Category').selectOption({ label: 'Unreserved (UR)' });
    await page.getByLabel('Marital status').selectOption({ label: 'Unmarried' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    await expect(rowValue(page, 'personal', "Father's name")).toHaveText('ABDUL KARIM');
    await expect(rowValue(page, 'personal', "Mother's name")).toHaveText('রহিমা বিবি');
    await expect(page.locator('.rb-inner-head .rb-badge')).toHaveText('2 of 5 sections complete');
    await expect(page.getByRole('status')).toHaveText('Personal details saved.');
    const puts = answers.filter((answer) => answer.method === 'PUT');
    expect(puts).toEqual([{ method: 'PUT', path: '/candidate/v1/profile/personal', status: 200 }]);

    const events = await world.auditEvents(account.id);
    expect(events.filter((event) => event.action === 'profile.personal_update')).toHaveLength(1);
  });

  test('TC-R1-12-67 (focus) a second Save with the same number of errors moves the focus to the summary', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    await page.goto('/profile?edit=personal');

    const summary = page.getByRole('main').getByRole('alert');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await expect(summary).toBeFocused();
    const links = await summary.getByRole('link').allTextContents();
    expect(links.length).toBeGreaterThan(0);

    // The focus goes to a field, then Save gives the same errors again.
    await summary.getByRole('link').first().click();
    await expect(summary).not.toBeFocused();
    await save.click();
    await expect(summary.getByRole('link')).toHaveText(links);
    await expect(summary).toBeFocused();
  });

  test('TC-R1-12-73 a save from a second tab gets the conflict message', async ({
    page,
    context,
    world,
  }) => {
    const account = await world.seedAccount(A1);
    await world.logIn(page, A1);
    const first = await world.api(page).put('personal', { version: 0, ...PERS1 });
    expect(first.status()).toBe(200);

    const page2 = await context.newPage();
    await page.goto('/profile?edit=personal');
    await page2.goto('/profile?edit=personal');

    // R1-93: the profile has no state yet, so each form asks it.
    await chooseResidenceState(page);
    await page.getByLabel("Father's name").fill('SUBRATA KUMAR MONDAL');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(rowValue(page, 'personal', "Father's name")).toHaveText('SUBRATA KUMAR MONDAL');

    await chooseResidenceState(page2);
    await page2.getByLabel("Mother's name").fill('MITA ROY');
    await page2.getByRole('button', { name: 'Save', exact: true }).click();
    // The route announcer of Next.js also has role="alert" (outside the main area).
    await expect(page2.getByRole('main').getByRole('alert')).toHaveText(CONFLICT);

    const row = await world.profileRow(account.id);
    expect(row).toMatchObject({
      father_name: 'SUBRATA KUMAR MONDAL',
      mother_name: 'MITA MONDAL',
      version: 2,
    });
  });
});
