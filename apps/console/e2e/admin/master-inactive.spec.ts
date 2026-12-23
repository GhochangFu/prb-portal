// The page "make inactive" (R1-107 Task 8, TC-R1-107-61): it shows where the row is in use before
// the confirm button, and it tells why a row must stay active.
import { expect, test } from './fixtures';
import { expectNotice, masterWorld, REASON, staffPage, valueOf } from './master-world';

const masters = masterWorld();
test.beforeEach(() => masters.reset());
test.afterEach(() => masters.reset());

const ROW = '/master-data/subdivisions/TS11';
const NEW_CODE =
  'A new row with a new code is not in these versions. Record a new version of the drive.';

test('TC-R1-107-61 the use of a row shows before it becomes inactive, and a row that must stay active has no button', async ({
  browser,
  world,
}) => {
  test.setTimeout(180_000);
  await masters.m0();
  await masters.use();
  const page = await staffPage(browser, world, 'SA1');
  const main = page.getByRole('main');
  try {
    await page.goto(ROW);
    await page.getByRole('link', { name: 'Make inactive', exact: true }).click();
    await expect(page).toHaveURL(`${ROW}/active`);
    const confirm = main.getByRole('button', { name: 'Make inactive', exact: true });
    await expect(confirm).toBeVisible();
    const facts = [
      main.getByText('Profiles that name this row: 2', { exact: true }),
      main.getByText('3 police stations, 2 active', { exact: true }),
      main.getByText('efr_test version 1, published', { exact: true }),
      main.getByText('efr_test version 2, recorded', { exact: true }),
      main.getByText(NEW_CODE, { exact: true }),
    ];
    const buttonTop = (await confirm.boundingBox())?.y ?? 0;
    for (const fact of facts) {
      await expect(fact).toBeVisible();
      expect((await fact.boundingBox())?.y ?? Infinity).toBeLessThan(buttonTop);
    }
    await expect(main.getByText('efr_test version 3')).toHaveCount(0);
    await main.getByRole('textbox', { name: 'Reason for the change' }).fill(REASON);
    await confirm.click();
    await expect(page).toHaveURL(`${ROW}?notice=inactive`);
    await expectNotice(page, 'The row is inactive now.');
    await expect(valueOf(page, 'Status')).toHaveText('Inactive');

    await page.getByRole('link', { name: 'Make active again', exact: true }).click();
    await expect(page).toHaveURL(`${ROW}/active`);
    await expect(main.getByText(NEW_CODE)).toHaveCount(0);
    await main.getByRole('textbox', { name: 'Reason for the change' }).fill(REASON);
    await main.getByRole('button', { name: 'Make active again', exact: true }).click();
    await expect(page).toHaveURL(`${ROW}?notice=active`);
    await expectNotice(page, 'The row is active now.');
    await expect(valueOf(page, 'Status')).toHaveText('Active');

    for (const [path, why] of [
      ['states/IN-WB', 'West Bengal must stay active'],
      [
        'commissionerates/17',
        'A police station names this commissionerate, so it must stay active',
      ],
    ] as const) {
      await page.goto(`/master-data/${path}/active`);
      await expect(main.getByText(why)).toBeVisible();
      await expect(main.locator('form')).toHaveCount(0);
      await expect(main.getByRole('button')).toHaveCount(0);
    }
    // A state shows the candidates that the change stops.
    await page.goto('/master-data/states/IN-WB');
    await expect(
      main.getByText('Candidates whose state of residence is this state: 2', { exact: true }),
    ).toBeVisible();
  } finally {
    await page.context().close();
  }
});

test('TC-R1-107-61 (parent) the page "make active again" tells that a parent is inactive', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  await masters.m0();
  const page = await staffPage(browser, world, 'SA1');
  const main = page.getByRole('main');
  // TS91 is in the inactive district TD9.
  const row = '/master-data/subdivisions/TS91';
  try {
    await page.goto(`${row}/active`);
    await main.getByRole('textbox', { name: 'Reason for the change' }).fill(REASON);
    await main.getByRole('button', { name: 'Make inactive', exact: true }).click();
    await expect(page).toHaveURL(`${row}?notice=inactive`);

    await page.goto(`${row}/active`);
    await expect(
      main.getByRole('button', { name: 'Make active again', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        'A parent of this row is inactive. Candidates cannot select this row in an address until the parent is active too.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.getByText('Candidates can select the row in an address again.')).toHaveCount(
      0,
    );
  } finally {
    await page.context().close();
  }
});

test('TC-R1-107-61 (commissionerate) the page tells the effect on the police stations, not on the candidates', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  await masters.m0();
  const page = await staffPage(browser, world, 'SA1');
  const main = page.getByRole('main');
  const row = '/master-data/commissionerates/TC9';
  try {
    // A new commissionerate: no police station names it.
    await page.goto('/master-data/commissionerates/new');
    await main.getByRole('textbox', { name: 'Code' }).fill('TC9');
    await main.getByRole('textbox', { name: 'English name' }).fill('Test Commissionerate Nine');
    await main.getByRole('textbox', { name: 'Bengali name' }).fill('পরীক্ষা');
    await main.getByRole('textbox', { name: 'Reason for the change' }).fill(REASON);
    await main.getByRole('button', { name: 'Add commissionerate', exact: true }).click();
    await expect(page).toHaveURL(/commissionerates\/TC9/);

    await page.goto(`${row}/active`);
    await expect(
      page.getByText(
        'A police station cannot name an inactive commissionerate. You can make the row active again.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.getByText('Candidates')).toHaveCount(0);
    await main.getByRole('textbox', { name: 'Reason for the change' }).fill(REASON);
    await main.getByRole('button', { name: 'Make inactive', exact: true }).click();
    await expect(page).toHaveURL(`${row}?notice=inactive`);

    await page.goto(`${row}/active`);
    await expect(
      page.getByText('A police station can name the commissionerate again.', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Candidates')).toHaveCount(0);
  } finally {
    await page.context().close();
  }
});
