// The forms of a configuration draft with a script (R1-108 Task 7b), in Chromium: the flow from a
// version to the check (TC-R1-108-47), a conflict of 2 persons (-49), the Indian time in another
// time zone (-50), the warnings (-52), the corrigendum (-53) and a text with HTML (-56).
import type { Page } from '@playwright/test';
import { DRAFTS, draftStaffPage, draftWorld, R, type DraftWorld } from './draft-world';
import { expect, test } from './fixtures';
import { expectNotice, hydrated, valueOf } from './master-world';

const R154 = 'The system cannot yet apply a corrigendum to the applications (R1-54).';

test.beforeEach(async ({ world }) => {
  await draftWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await draftWorld(world).reset();
});

const field = (page: Page, id: string) => page.locator(`[id="${id}"]`);

async function save(page: Page, button: string, notice: string): Promise<void> {
  await hydrated(page, button);
  await page.getByRole('button', { name: button, exact: true }).click();
  await expectNotice(page, notice);
}

async function setDates(page: Page, opens: string, closes: string, year: string): Promise<void> {
  await field(page, 'dates-opensAt').fill(opens);
  await field(page, 'dates-closesAt').fill(closes);
  await field(page, 'dates-ageReferenceDate-year').fill(year);
}

test('TC-R1-108-47 a super admin changes the name, the closing time and the fee of a draft', async ({
  browser,
  world,
}) => {
  test.setTimeout(150_000);
  await draftWorld(world).open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    await page.goto(`/drives/${R.code}/versions/${String(R.version)}`);
    await page.getByRole('link', { name: 'Make a draft from this version', exact: true }).click();
    await page.getByLabel('Drive code of the draft').fill('kp_cons_2027');
    await page.getByRole('button', { name: 'Start the draft', exact: true }).click();
    await expectNotice(page, 'The draft is started.');
    const writer = world.seeded('SA1').name;

    await field(page, 'names-nameEn').fill('KP Constable 2027');
    await save(page, 'Save the names', 'The names and the advertisement number are saved.');
    await expect(page).toHaveURL(/\?notice=names-saved&check=1#names$/);
    await expect(field(page, 'names-nameEn')).toHaveValue('KP Constable 2027');
    await expect(valueOf(page, 'Last writer')).toHaveText(writer);
    await expect(valueOf(page, 'Last change')).toHaveText(/ IST$/);

    await field(page, 'dates-closesAt').fill('2024-03-30T23:59:59');
    await save(page, 'Save the dates', 'The dates are saved.');
    await expect(field(page, 'dates-closesAt')).toHaveValue('2024-03-30T23:59:59');
    await expect(valueOf(page, 'Last writer')).toHaveText(writer);

    // The second fee row of the drive is fee_full. A comma: the error is beside the field, and the
    // typed value stays with no call.
    await expect(page.getByRole('group', { name: 'Fee row 2: fee_full' })).toBeVisible();
    const fee = field(page, 'fee-1-applicationFee');
    await expect(fee).toHaveValue('150');
    await fee.fill('1,600');
    await hydrated(page, 'Save the fees');
    await page.getByRole('button', { name: 'Save the fees', exact: true }).click();
    await expect(page.getByRole('main').getByRole('alert')).toBeFocused();
    await expect(page).toHaveTitle(/^Error: /);
    await expect(fee).toHaveAttribute('aria-invalid', 'true');
    await expect(fee).toHaveValue('1,600');
    await expect(page).toHaveURL(/notice=dates-saved/);
    await page.getByRole('link', { name: /^Fee row 2: application fee/ }).click();
    await expect(fee).toBeFocused();

    await fee.fill('160');
    await save(page, 'Save the fees', 'The fees are saved.');
    await expect(fee).toHaveValue('160');
    await expect(valueOf(page, 'Last writer')).toHaveText(writer);

    await expect(page.getByRole('main')).toContainText('This result is for revision 4');
    await expect(valueOf(page, 'Candidates in the test')).toHaveText('195');
    await expect(valueOf(page, 'Failed')).toHaveText('150');
    await expect(page.getByRole('main')).toContainText('A person must accept each changed result.');

    // The page keeps each saved value with no notice and no check.
    await page.goto(new URL(page.url()).pathname);
    await expect(field(page, 'names-nameEn')).toHaveValue('KP Constable 2027');
    await expect(field(page, 'dates-closesAt')).toHaveValue('2024-03-30T23:59:59');
    await expect(fee).toHaveValue('160');
    await expect(page.getByRole('main')).not.toContainText('This result is for revision');
  } finally {
    await page.context().close();
  }
});

test('TC-R1-108-49 the second person of a conflict sees the present and the typed values', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const sa2 = await draftStaffPage(browser, world, 'SA2');
  try {
    const draft = `${DRAFTS}/${await drafts.startDraft(sa1, R, 'kp_cons_2027')}`;
    await sa1.goto(draft);
    await sa2.goto(draft);
    await field(sa2, 'names-nameEn').fill('Name of the second person');
    await save(sa2, 'Save the names', 'The names and the advertisement number are saved.');

    await field(sa1, 'names-nameEn').fill('Name of the first person');
    await field(sa1, 'names-advertisementNo').fill('KP/2027');
    await hydrated(sa1, 'Save the names');
    const answer = sa1.waitForResponse((response) => response.request().method() === 'POST');
    await sa1.getByRole('button', { name: 'Save the names', exact: true }).click();
    expect((await answer).status()).toBe(409);
    const main = sa1.getByRole('main');
    await expect(sa1.getByRole('heading', { level: 1 })).toHaveText(
      'This draft changed after you opened it',
    );
    await expect(main).toContainText(world.seeded('SA2').name);
    await expect(main).toContainText(/ (am|pm) IST/);
    const row = sa1.getByRole('row', { name: /^English name/ });
    await expect(row.getByRole('cell')).toHaveText([
      'Name of the second person',
      'Name of the first person',
    ]);
    await expect(sa1.getByRole('row', { name: /^Advertisement number/ })).toContainText('KP/2027');

    await sa1.getByRole('link', { name: 'Go back to the draft', exact: true }).click();
    await expect(field(sa1, 'names-nameEn')).toHaveValue('Name of the second person');
    await expect(field(sa1, 'names-advertisementNo')).toHaveValue('KPCONSLADYCONS24');
  } finally {
    await sa1.context().close();
    await sa2.context().close();
  }
});

test('TC-R1-108-50 the dates are Indian time with seconds in each time zone', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1', { timezoneId: 'America/New_York' });
  try {
    const id = await drafts.startDraft(page, R, 'kp_cons_2027');
    const hash = async (): Promise<string> => {
      const answer = await page.request.get(`/admin/v1/drive-drafts/${id}/check`);
      return ((await answer.json()) as { contentHash: string }).contentHash;
    };
    const before = await hash();
    expect(before).toMatch(/^[0-9a-f]{64}$/);
    await page.goto(`${DRAFTS}/${id}`);
    const main = page.getByRole('main');
    for (const button of ['Save the dates', 'Save the edit window']) {
      await expect(page.getByLabel('Opening time (IST)')).toHaveValue('2024-03-01T00:00:01');
      await expect(page.getByLabel('Closing time (IST)')).toHaveValue('2024-03-29T23:59:59');
      await expect(main).toContainText('1 March 2024, 12:00:01 am IST');
      await expect(main).toContainText('29 March 2024, 11:59:59 pm IST');
      await save(
        page,
        button,
        button === 'Save the dates' ? 'The dates are saved.' : 'The edit window is saved.',
      );
    }
    expect(await hash()).toBe(before);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-108-52 and -53 the warnings of the dates, and the corrigendum of version 2 or higher', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  const main = page.getByRole('main');
  const PAST = 'The closing time is in the past.';
  const YEARS = 'can have fixed years of the source';
  try {
    const d1 = await drafts.startDraft(page, R, 'kp_cons_2027');
    await page.goto(`${DRAFTS}/${d1}`);
    // The dates of 2024.
    await expect(main).toContainText(PAST);
    await expect(main).not.toContainText(YEARS);
    await expect(main).not.toContainText(R154);

    await setDates(page, '2027-03-01T00:00:01', '2027-03-29T23:59:59', '2027');
    await save(page, 'Save the dates', 'The dates are saved.');
    await expect(main).toContainText(YEARS);
    await expect(main).toContainText('The edit window names no field');
    await expect(main).not.toContainText(PAST);
    // A warning does not stop a save.
    await field(page, 'names-nameEn').fill('KP Constable 2027');
    await save(page, 'Save the names', 'The names and the advertisement number are saved.');

    // The edit window of 2024 opens before the new closing time. After a save the notice has the
    // focus; after a check the error list has it, and its link goes to the input.
    const alert = main.getByRole('alert');
    const opens = field(page, 'edit-window-opensAt');
    for (const url of [/notice=names-saved/, /\?check=1$/]) {
      // The second link has the URL of the page: it runs the check again.
      await expect(page).toHaveURL(url);
      const loaded = page.waitForResponse((response) => response.url().endsWith('?check=1'));
      await page.getByRole('link', { name: 'Check the draft again', exact: true }).click();
      await loaded;
      await expect(alert).toBeFocused();
    }
    await alert.getByRole('link', { name: /^Edit window opens/ }).click();
    await expect(opens).toBeFocused();
    await expect(opens).toHaveAttribute('aria-describedby', /edit-window-opensAt-error/);
    // With no edit window its fields go away, and the check has no error there.
    await page.getByRole('radio', { name: 'No', exact: true }).first().check();
    await expect(opens).toBeHidden();
    await save(page, 'Save the edit window', 'The edit window is saved.');
    await expect(opens).toBeHidden();
    await expect(alert).toHaveCount(0);

    const d2 = await drafts.startDraft(page, R, R.code);
    await page.goto(`${DRAFTS}/${d2}`);
    await expect(valueOf(page, 'Drive code')).toHaveText(R.code);
    await expect(page.locator(`main input[value="${R.code}"]`)).toHaveCount(0);
    expect(Number(await valueOf(page, 'Version').textContent())).toBeGreaterThan(1);
    await expect(main).toContainText(R154);
    await expect(main.locator('ol:not(.rb-console-trail) li')).toHaveCount(5);
  } finally {
    await page.context().close();
  }
});

// Saves a part through the route of the admin group, as another client can do.
async function saveByApi(page: Page, id: string, body: object): Promise<void> {
  const answer = await page.request.post(`/admin/v1/drive-drafts/${id}/basic`, {
    headers: { origin: new URL(page.url()).origin },
    data: body,
  });
  expect(answer.status(), await answer.text()).toBe(200);
}

async function markupDraft(page: Page, drafts: DraftWorld): Promise<string> {
  const id = await drafts.startDraft(page, R, 'kp_cons_2027');
  await saveByApi(page, id, {
    revision: 1,
    part: 'names',
    names: { nameEn: '<img src=x onerror=alert(1)>', nameBn: 'কনস্টেবল', advertisementNo: 'KP/1' },
  });
  await saveByApi(page, id, {
    revision: 2,
    part: 'posts',
    posts: [{ from: null, code: 'si', nameEn: '<b>x</b>', nameBn: 'পদ', total: 1 }],
  });
  return id;
}

test('TC-R1-108-56 a text with HTML shows with the same characters', async ({ browser, world }) => {
  test.setTimeout(120_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const pa1 = await draftStaffPage(browser, world, 'PA1');
  let dialogs = 0;
  try {
    const id = await markupDraft(sa1, drafts);
    for (const page of [sa1, pa1]) {
      page.on('dialog', (dialog) => {
        dialogs += 1;
        void dialog.dismiss();
      });
      for (const path of [DRAFTS, `${DRAFTS}/${id}`, `${DRAFTS}/${id}?check=1#check`]) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.locator('img[src="x"]')).toHaveCount(0);
        await expect(page.locator('b', { hasText: /^x$/ })).toHaveCount(0);
      }
    }
    await expect(field(sa1, 'names-nameEn')).toHaveValue('<img src=x onerror=alert(1)>');
    await expect(field(sa1, 'post-0-nameEn')).toHaveValue('<b>x</b>');
    await expect(valueOf(pa1, 'English name')).toHaveText('<img src=x onerror=alert(1)>');
    await expect(valueOf(pa1, 'Post 1: English name')).toHaveText('<b>x</b>');
    await sa1.goto(DRAFTS);
    await expect(sa1.getByRole('main')).toContainText('<img src=x onerror=alert(1)>');
    expect(dialogs).toBe(0);
  } finally {
    await sa1.context().close();
    await pa1.context().close();
  }
});
