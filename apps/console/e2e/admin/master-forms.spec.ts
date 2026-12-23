// The forms of the master data with no JavaScript and with a double click (R1-107 Task 8,
// TC-R1-107-62): an old page does not overwrite a newer change (L6), a form error shows at its
// field, and a double click makes 1 row.
import { expect, test } from './fixtures';
import { expectNotice, hydrated, masterWorld, REASON, staffPage, valueOf } from './master-world';

const masters = masterWorld();
test.beforeEach(() => masters.reset());
test.afterEach(() => masters.reset());

const ROW = '/master-data/districts/TD2';

test('TC-R1-107-62 an old form changes nothing, a missing reason shows at its field, and a double click makes 1 row', async ({
  browser,
  world,
}) => {
  test.setTimeout(180_000);
  await masters.m0();
  const plain = await staffPage(browser, world, 'SA1', { javaScriptEnabled: false });
  const sa2 = await staffPage(browser, world, 'SA2');
  try {
    await plain.goto(ROW);
    const nameOf = (page: typeof plain) =>
      page.getByRole('main').getByRole('textbox', { name: 'English name' });
    const reasonOf = (page: typeof plain) =>
      page.getByRole('main').getByRole('textbox', { name: 'Reason for the change' });
    const save = (page: typeof plain) =>
      page.getByRole('button', { name: 'Save the names', exact: true }).click();

    // SA2 renames TD2 while SA1 has the form open.
    await sa2.goto(ROW);
    await nameOf(sa2).fill('Nadia District');
    await reasonOf(sa2).fill(REASON);
    await save(sa2);
    await expect(sa2).toHaveURL(`${ROW}?notice=renamed`);

    // SA1 sends the old form.
    await nameOf(plain).fill('Nadia B');
    await reasonOf(plain).fill(REASON);
    await save(plain);
    await expect(plain).toHaveURL(`${ROW}?notice=changed`);
    await expect(plain.getByRole('main').getByRole('status')).toHaveText(
      'This row changed after you opened the page. The page shows the new values.',
    );
    await expect(valueOf(plain, 'English name')).toHaveText('Nadia District');
    await expect(nameOf(plain)).toHaveValue('Nadia District');

    // A form with no reason.
    await nameOf(plain).fill('Nadia C');
    await save(plain);
    await expect(plain).toHaveURL(`${ROW}?form=names&error=reason_required`);
    await expect(plain).toHaveTitle(/^Error: /);
    const summary = plain.locator('.rb-errsum');
    await expect(summary.getByRole('heading')).toHaveText('There is a problem');
    const link = summary.getByRole('link', { name: 'Enter the reason', exact: true });
    await expect(link).toHaveAttribute(
      'href',
      `#${(await reasonOf(plain).getAttribute('id')) ?? ''}`,
    );
    await expect(reasonOf(plain)).toHaveAttribute('aria-invalid', 'true');
    await expect(reasonOf(plain)).toHaveAccessibleDescription('Enter the reason');
    await expect(valueOf(plain, 'English name')).toHaveText('Nadia District');

    // With JavaScript: a double click on the button of a good add.
    await sa2.goto('/master-data/districts/new');
    await hydrated(sa2, 'Add district');
    await sa2.getByRole('textbox', { name: 'Code' }).fill('TD3');
    await nameOf(sa2).fill('New District');
    await sa2.getByRole('textbox', { name: 'Bengali name' }).fill('নতুন জেলা');
    await reasonOf(sa2).fill(REASON);
    await sa2.getByRole('button', { name: 'Add district', exact: true }).dblclick();
    await expect(sa2).toHaveURL('/master-data/districts/TD3?notice=added');
    await expectNotice(sa2, 'The row is added.');
    await expect(sa2.locator('.rb-errsum')).toHaveCount(0);
    expect(await masters.districts('TD3')).toBe(1);
    expect(await world.auditCount('master.add')).toBe(1);
    expect(
      (await world.mRequests()).filter(
        (one) => one.method === 'POST' && one.path === '/admin/v1/master-data/districts',
      ),
    ).toHaveLength(1);
  } finally {
    await plain.context().close();
    await sa2.context().close();
  }
});
