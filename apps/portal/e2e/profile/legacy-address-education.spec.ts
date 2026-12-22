// The state confirmation of the address (TC-R1-61-103) and the marks and the grade of the
// education (TC-R1-61-104) in the browser (R1-61).
import type { Page } from '@playwright/test';
import { V1280 } from '../helpers';
import { en } from './legacy-texts';
import { rowValue } from './page-helpers';
import { A1, PERS1 } from './world';
import { expect, test } from './fixtures';

const ADDRESS_PUT = '/candidate/v1/profile/address';
const EDUCATION_PUT = '/candidate/v1/profile/education';

function save(page: Page) {
  return page.getByRole('button', { name: 'Save', exact: true });
}

function puts(page: Page, path: string): () => number {
  let count = 0;
  page.on('request', (request) => {
    if (request.method() === 'PUT' && new URL(request.url()).pathname === path) count += 1;
  });
  return () => count;
}

test.describe('the state confirmation of the address', () => {
  test('TC-R1-61-103 the state confirmation in the form', async ({ page, world }) => {
    await page.setViewportSize(V1280);
    // R1-93 (owner answer Q7 b): a saved state is locked and the address form has no confirmation
    // select then. The test uses a profile with the personal details (sent with no state) and no
    // address, so the form asks the state and its confirmation.
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    expect((await world.api(page).put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    await page.goto('/profile?edit=address');

    const permanent = page.getByRole('group', { name: 'Permanent address' });
    const state = permanent.locator('#permanent-stateCode');
    const confirm = permanent.getByLabel('Confirm state of permanent residence');
    await state.selectOption({ label: 'West Bengal' });
    await expect(confirm).toHaveValue('');
    await expect(confirm.locator('option')).toHaveText([
      'Select state',
      'Assam',
      'Delhi',
      'West Bengal',
    ]);
    await expect(state.locator('option')).toHaveText([
      'Select state',
      'Assam',
      'Delhi',
      'West Bengal',
    ]);
    // The same row at V1280: the 2 selects have the same y and the confirmation is next to the state.
    const stateBox = await state.boundingBox();
    const confirmBox = await confirm.boundingBox();
    expect(stateBox).not.toBeNull();
    expect(confirmBox).not.toBeNull();
    expect(Math.abs((stateBox?.y ?? 0) - (confirmBox?.y ?? 1000))).toBeLessThan(2);
    expect(confirmBox?.x ?? 0).toBeGreaterThan(stateBox?.x ?? 0);

    // A change of the state clears the confirmation.
    await confirm.selectOption({ label: 'West Bengal' });
    await expect(confirm).toHaveValue('IN-WB');
    await state.selectOption({ label: 'Assam' });
    await expect(confirm).toHaveValue('');
    await state.selectOption({ label: 'West Bengal' });
    await permanent.getByLabel('House, street and locality').fill('12/3 Station Road');
    await permanent.getByLabel('District').selectOption({ label: 'Paschim Bardhaman' });
    await permanent.getByLabel('Police station').selectOption({ label: 'Asansol (North)' });
    await permanent.getByLabel('Post office').fill('Ushagram');
    await permanent.getByLabel('PIN code').fill('713303');
    await permanent.getByLabel('Nearest railway station').fill('Asansol Junction');
    await page.getByRole('radio', { name: 'Yes', exact: true }).check();

    // A state that is not the state of the address (Assam is the other state of the masters
    // fixture; Jharkhand of the test case is not in it): the text on the field, 0 PUT.
    const count = puts(page, ADDRESS_PUT);
    await confirm.selectOption({ label: 'Assam' });
    await save(page).click();
    const mismatch = en('profile.error.confirmPermanentStateCode.confirm_mismatch');
    await expect(page.locator('#confirmPermanentStateCode-error')).toHaveText(mismatch);
    expect(count()).toBe(0);

    // The same state: saved, and the body has the confirmation.
    await confirm.selectOption({ label: 'West Bengal' });
    const request = page.waitForRequest(
      (r) => r.method() === 'PUT' && new URL(r.url()).pathname === ADDRESS_PUT,
    );
    const answer = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === ADDRESS_PUT,
    );
    await save(page).click();
    expect(
      ((await request).postDataJSON() as Record<string, unknown>).confirmPermanentStateCode,
    ).toBe('IN-WB');
    expect((await answer).status()).toBe(200);

    // After the save the state is locked: no state select and no confirmation select.
    await page.goto('/profile?edit=address');
    await expect(permanent.getByRole('group', { name: 'State', exact: true })).toContainText(
      'West Bengal',
    );
    await expect(confirm).toHaveCount(0);
  });
});

test.describe('the marks and the grade of the education', () => {
  test('TC-R1-61-104 the marks and the grade in the form', async ({ page, world }) => {
    await page.setViewportSize(V1280);
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);
    // OLD has no marks and no grade: the notice of rule D5 shows.
    await page.goto('/profile');
    await expect(page.getByText(en('profile.pending.education'))).toBeVisible();
    await page.goto('/profile?edit=education');

    const first = page.getByRole('group', { name: 'Qualification 1' });
    const second = page.getByRole('group', { name: 'Qualification 2' });
    for (const group of [first, second]) {
      await expect(group.getByLabel('Percentage of marks')).toHaveAttribute('inputmode', 'decimal');
      await expect(group.getByLabel('Grade')).toBeVisible();
    }

    const count = puts(page, EDUCATION_PUT);
    await first.getByLabel('Percentage of marks').fill('100.01');
    await save(page).click();
    const range = en('profile.error.marks.marks_out_of_range');
    const needed = 'Enter the percentage of marks or the grade';
    expect(en('profile.error.marks.required')).toBe(needed);
    await expect(first.locator('[id$="-marks-error"]')).toHaveText(range);
    // A qualification with neither shows the text of the rule.
    await expect(second.locator('[id$="-marks-error"]')).toHaveText(needed);
    expect(count()).toBe(0);

    await first.getByLabel('Percentage of marks').fill('78.25');
    await save(page).click();
    await expect(first.locator('[id$="-marks-error"]')).toHaveCount(0);
    await expect(second.locator('[id$="-marks-error"]')).toHaveText(needed);
    expect(count()).toBe(0);

    await second.getByLabel('Grade').fill('A+');
    const answer = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === EDUCATION_PUT,
    );
    await save(page).click();
    expect((await answer).status()).toBe(200);
    await expect(page.getByRole('status')).toHaveText('Education saved.');
    await expect(rowValue(page, 'education', 'Madhyamik')).toContainText('78.25%');
    await expect(rowValue(page, 'education', 'Higher Secondary')).toContainText('A+');
    // The notice of rule D5 is gone.
    await expect(page.getByText(en('profile.pending.education'))).toHaveCount(0);
  });
});
