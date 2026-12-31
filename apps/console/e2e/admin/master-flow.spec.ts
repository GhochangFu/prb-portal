// The work of a super admin with the police stations (R1-107 Task 8, TC-R1-107-60): search, pages,
// add, a corrected name and a commissionerate.
import { expect, test } from './fixtures';
import { expectNotice, masterWorld, REASON, staffPage, valueOf } from './master-world';
import { tableOf, tableTexts } from './pages';

const masters = masterWorld();
test.beforeEach(() => masters.reset());
test.afterEach(() => masters.reset());

const LIST = '/master-data/police-stations';
const ROW = `${LIST}/TP113`;
const NAME_BN = 'আসানসোল (পূর্ব)';
const NAME_BN_NEW = 'আসানসোল পূর্ব';

test('TC-R1-107-60 a super admin searches, adds a police station, corrects it and sets its commissionerate', async ({
  browser,
  world,
}) => {
  test.setTimeout(180_000);
  await masters.p127();
  const page = await staffPage(browser, world, 'SA1');
  const status = page.getByRole('main').getByRole('status');
  const table = tableOf(page, 'Police stations');
  try {
    // Search, the next page with the same filter, and clear.
    await page.goto(LIST);
    await expect(status).toHaveText('127 police stations');
    await page.getByRole('textbox', { name: 'Search text' }).fill('zp');
    await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
    await expect(status).toHaveText('120 police stations');
    await expect(page.getByRole('heading', { name: 'Results', exact: true })).toBeFocused();
    expect((await tableTexts(table)).head).toEqual([
      'Code',
      'English name',
      'Bengali name',
      'Subdivision',
      'District',
      'Commissionerate',
      'Status',
      'Row',
    ]);
    const first = (await tableTexts(table)).rows[0]?.map((text) => text.replace(/\s+/g, ' '));
    expect(first).toEqual([
      'ZP001',
      'Sample PS 001',
      'নমুনা থানা 001',
      'Krishnanagar Sadar (TS21)',
      'Nadia (TD2)',
      'None',
      'Active',
      'Open ZP001',
    ]);
    await page.getByRole('link', { name: 'Next page', exact: true }).click();
    await expect(page).toHaveURL(/[?&]cursor=/);
    expect(new URL(page.url()).searchParams.get('q')).toBe('zp');
    await expect(page.getByRole('textbox', { name: 'Search text' })).toHaveValue('zp');
    await expect(status).toHaveText('120 police stations');
    const second = (await tableTexts(table)).rows.map((row) => row[0]);
    expect(second[0]).toBe('ZP051');
    expect(second).toHaveLength(50);
    await page.getByRole('link', { name: 'Clear filters', exact: true }).click();
    await expect(page).toHaveURL(LIST);
    await expect(status).toHaveText('127 police stations');

    // Add TP113 in TS11.
    await page.getByRole('link', { name: 'Add a police station', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Add a police station');
    await page.getByRole('textbox', { name: 'Code' }).fill('TP113');
    await page
      .getByRole('combobox', { name: 'Subdivision' })
      .selectOption({ label: 'Asansol Sadar (TS11)' });
    await page.getByRole('textbox', { name: 'English name' }).fill('Asansol (East)');
    const nameBn = page.getByRole('textbox', { name: 'Bengali name' });
    await expect(nameBn).toHaveAttribute('lang', 'bn');
    await nameBn.fill(NAME_BN);
    await page.getByRole('textbox', { name: 'Reason for the change' }).fill(REASON);
    await page.getByRole('button', { name: 'Add police station', exact: true }).click();
    await expect(page).toHaveURL(`${ROW}?notice=added`);
    await expectNotice(page, 'The row is added.');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Asansol (East) (TP113)');
    await expect(valueOf(page, 'Subdivision')).toHaveText('Asansol Sadar (TS11)');
    await expect(valueOf(page, 'District')).toHaveText('Paschim Bardhaman (TD1)');
    await expect(valueOf(page, 'Commissionerate')).toHaveText('None');
    await expect(valueOf(page, 'Status')).toHaveText('Active');
    await expect(valueOf(page, 'Bengali name').locator('[lang="bn"]')).toHaveText(NAME_BN);

    // Correct the Bengali name.
    const names = page.getByRole('region', { name: 'Correct the names', exact: true });
    await names.getByRole('textbox', { name: 'Bengali name' }).fill(NAME_BN_NEW);
    await names.getByRole('textbox', { name: 'Reason for the change' }).fill(REASON);
    await names.getByRole('button', { name: 'Save the names', exact: true }).click();
    await expect(page).toHaveURL(`${ROW}?notice=renamed`);
    await expectNotice(page, 'The names are changed.');
    await expect(valueOf(page, 'Bengali name').locator('[lang="bn"]')).toHaveText(NAME_BN_NEW);

    // Set the commissionerate. An inactive one is not in the list.
    const unit = page.getByRole('region', { name: 'Change the commissionerate', exact: true });
    const select = unit.getByRole('combobox', { name: 'Commissionerate' });
    await expect(select.locator('option')).toHaveText([
      'None',
      'Test Commissionerate Seventeen (17)',
    ]);
    await select.selectOption('17');
    await unit.getByRole('textbox', { name: 'Reason for the change' }).fill(REASON);
    await unit.getByRole('button', { name: 'Save the commissionerate', exact: true }).click();
    await expect(page).toHaveURL(`${ROW}?notice=unit`);
    await expectNotice(page, 'The commissionerate is changed.');
    await expect(valueOf(page, 'Commissionerate')).toHaveText(
      'Test Commissionerate Seventeen (17)',
    );
    expect(await masters.policeStation('TP113')).toMatchObject({
      subdivision_code: 'TS11',
      commissionerate_code: '17',
      name_en: 'Asansol (East)',
      name_bn: NAME_BN_NEW.normalize('NFC'),
      active: true,
    });
    // The log of the console server has no name and no reason.
    const log = (await world.consoleLog()).join('\n');
    for (const text of ['Asansol', 'আসানসোল', REASON]) expect(log).not.toContain(text);
  } finally {
    await page.context().close();
  }
});
