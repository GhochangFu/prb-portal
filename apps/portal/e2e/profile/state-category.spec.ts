// R1-93 (owner decision 2026-12-21, point 3): a candidate whose permanent address is outside West
// Bengal is always UR. The address save sets the category UR and the page says so; the personal
// form then shows the category as a read-only value, so the candidate cannot pick another one.
import { rowValue } from './page-helpers';
import { A2, ADDR1, ADDR3, PERS1, addressBody } from './world';
import { expect, test } from './fixtures';

const SAVED_UR =
  'Address saved. Your permanent address is outside West Bengal, so your category is now Unreserved (UR).';

test.describe('R1-93 the category of an address in another state', () => {
  test('TC-R1-93-41 an address in another state sets UR and the personal form locks the category', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    const api = world.api(page);
    expect((await api.put('personal', { version: 0, ...PERS1, category: 'SC' })).status()).toBe(
      200,
    );

    // The address form of the page: the state of the permanent address is another state.
    await page.goto('/profile?edit=address');
    const saved = await api.put('address', { version: 1, ...addressBody(ADDR3) });
    expect(saved.status()).toBe(200);
    const body = (await saved.json()) as { personal: { category: string } };
    expect(body.personal.category).toBe('UR');

    await page.goto('/profile');
    await expect(rowValue(page, 'personal', 'Category')).toHaveText('Unreserved (UR)');

    await page.goto('/profile?edit=personal');
    const form = page.locator('form');
    // No select: the category is a read-only value with a hint.
    await expect(form.getByRole('combobox', { name: 'Category' })).toHaveCount(0);
    const category = form.getByRole('group', { name: 'Category', exact: true });
    await expect(category).toContainText('Unreserved (UR)');
    await expect(category).toContainText('outside West Bengal');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Personal details saved.');
    await expect(rowValue(page, 'personal', 'Category')).toHaveText('Unreserved (UR)');
  });

  test('TC-R1-93-42 the address form save in another state shows the status text of the UR change', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    const api = world.api(page);
    expect((await api.put('personal', { version: 0, ...PERS1, category: 'OBC' })).status()).toBe(
      200,
    );
    expect((await api.put('address', { version: 1, ...addressBody(ADDR3) })).status()).toBe(200);
    // The category is UR now; a save of the same address gives the plain status text.
    await page.goto('/profile?edit=address');
    // The form asks for the confirmation of the state again (R1-61 P20).
    await page
      .getByRole('group', { name: 'Permanent address' })
      .getByLabel('Confirm state of permanent residence')
      .selectOption(ADDR3.stateCode);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Address saved.');
  });

  test('TC-R1-93-43 a save of the address form from West Bengal to another state says the category is UR', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    const api = world.api(page);
    expect((await api.put('personal', { version: 0, ...PERS1, category: 'OBC' })).status()).toBe(
      200,
    );
    expect((await api.put('address', { version: 1, ...addressBody(ADDR1) })).status()).toBe(200);
    // The form has the stored West Bengal address. The candidate changes the state only.
    await page.goto('/profile?edit=address');
    const group = page.getByRole('group', { name: 'Permanent address' });
    await group.getByLabel(/^State/).selectOption(ADDR3.stateCode);
    await group.getByLabel('Confirm state of permanent residence').selectOption(ADDR3.stateCode);
    await group.getByLabel('District').fill(ADDR3.districtName);
    await group.getByLabel('Police station').fill(ADDR3.policeStationName);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(SAVED_UR);
    await expect(rowValue(page, 'personal', 'Category')).toHaveText('Unreserved (UR)');
  });
});
