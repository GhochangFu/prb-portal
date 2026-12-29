// R1-93 (owner answer Q7 b, 2026-12-22): the personal details ask the state of permanent residence
// and its confirmation before the category, with a warning that the state cannot change after the
// save. Another state shows the category UR read-only. After the save the state is read-only in
// the personal form, the read view and the address form. A profile with an address from before
// this rule has the state of that address as its locked state.
import { rowValue } from './page-helpers';
import { A2, ADDR3, PERS1 } from './world';
import { expect, test } from './fixtures';
import { readFileSync } from 'node:fs';

const WARNING = /You cannot change it after you save it/;
const LOCKED = 'You saved this state. You cannot change it.';

type Messages = Record<string, string>;
const bnTexts = JSON.parse(
  readFileSync(new URL('../../../../packages/ui/i18n/bn.json', import.meta.url), 'utf8'),
) as Messages;

test.describe('R1-93 the state of permanent residence', () => {
  test('TC-R1-93-92 the personal form asks the state first; another state locks UR; then the state is read-only', async ({
    page,
    world,
  }) => {
    const account = await world.seedAccount(A2);
    await world.logIn(page, A2);
    await page.goto('/profile?edit=personal');
    const form = page.locator('form');
    await expect(form.locator('.rb-notice').filter({ hasText: WARNING })).toBeVisible();
    // The label has the required mark, so the field is found by its id; the label text is checked.
    const state = form.locator('#permanentStateCode');
    await expect(form.locator('label[for="permanentStateCode"]')).toContainText(
      'State of permanent residence',
    );
    const category = form.getByRole('combobox', { name: 'Category' });
    // The state comes before the category in the form.
    const before = await state.evaluate(
      (node, other) => Boolean(node.compareDocumentPosition(other as Node) & 4),
      await category.elementHandle(),
    );
    expect(before).toBe(true);

    await state.selectOption(ADDR3.stateCode);
    await form.getByLabel('Confirm state of permanent residence').selectOption(ADDR3.stateCode);
    // Another state: the category is UR, read-only.
    await expect(form.getByRole('combobox', { name: 'Category' })).toHaveCount(0);
    await expect(form.getByRole('group', { name: 'Category', exact: true })).toContainText(
      'Unreserved (UR)',
    );
    await page.getByLabel("Father's name").fill(PERS1.fatherName);
    await page.getByLabel("Mother's name").fill(PERS1.motherName);
    await page.getByLabel('Gender').selectOption(PERS1.gender);
    await page.getByLabel('Marital status').selectOption({ label: 'Unmarried' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Personal details saved.');
    await expect(rowValue(page, 'personal', 'State of permanent residence')).toHaveText('Assam');
    await expect(rowValue(page, 'personal', 'Category')).toHaveText('Unreserved (UR)');
    expect((await world.profileRow(account.id))?.residence_state_code).toBe('IN-AS');

    // The form again: the state is a read-only value, with no select and no warning.
    await page.goto('/profile?edit=personal');
    await expect(form.getByRole('combobox', { name: 'State of permanent residence' })).toHaveCount(
      0,
    );
    const locked = form.getByRole('group', { name: 'State of permanent residence', exact: true });
    await expect(locked).toContainText('Assam');
    await expect(locked).toContainText(LOCKED);
    await expect(form.locator('.rb-notice').filter({ hasText: WARNING })).toHaveCount(0);
  });

  test('TC-R1-93-93 the address form shows the locked state read-only and saves the address in it', async ({
    page,
    world,
  }) => {
    const account = await world.seedAccount(A2);
    await world.logIn(page, A2);
    const api = world.api(page);
    const saved = await api.put('personal', {
      version: 0,
      ...PERS1,
      category: 'UR',
      permanentStateCode: ADDR3.stateCode,
      confirmPermanentStateCode: ADDR3.stateCode,
    });
    expect(saved.status()).toBe(200);
    await page.goto('/profile?edit=address');
    const group = page.getByRole('group', { name: 'Permanent address' });
    await expect(group.getByRole('combobox', { name: /^State/ })).toHaveCount(0);
    await expect(group.getByLabel('Confirm state of permanent residence')).toHaveCount(0);
    await expect(group.getByRole('group', { name: 'State', exact: true })).toContainText('Assam');
    await group.getByLabel('House, street and locality').fill(ADDR3.line);
    await group.getByLabel('District').fill(ADDR3.districtName);
    await group.getByLabel('Police station').fill(ADDR3.policeStationName);
    await group.getByLabel('Post office').fill(ADDR3.postOffice);
    await group.getByLabel('PIN code').fill(ADDR3.pinCode);
    await group.getByLabel('Nearest railway station').fill(ADDR3.railwayStation);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Address saved.');
    expect((await world.profileRow(account.id))?.perm_state_code).toBe('IN-AS');
  });

  test('TC-R1-93-94 a profile with an address from before this rule shows the address state read-only', async ({
    page,
    world,
  }) => {
    const account = await world.seedAccount(A2);
    await world.seedFull(account.id);
    await world.logIn(page, A2);
    await page.goto('/profile?edit=personal');
    const form = page.locator('form');
    await expect(form.getByRole('combobox', { name: 'State of permanent residence' })).toHaveCount(
      0,
    );
    await expect(
      form.getByRole('group', { name: 'State of permanent residence', exact: true }),
    ).toContainText('West Bengal');
  });

  test('TC-R1-93-96 the Bengali personal form shows the warning in Bengali', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    await page.goto('/bn/profile?edit=personal');
    const warning = bnTexts['profile.notice.stateWarning'] ?? 'missing';
    await expect(page.locator('form').locator('.rb-notice-warning')).toContainText(warning);
    await expect(page.locator('form label[for="permanentStateCode"]')).toContainText(
      bnTexts['profile.field.permanentState'] ?? 'missing',
    );
    await expect(page.locator('form #permanentStateCode')).toBeVisible();
  });
});
