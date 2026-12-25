// The goal of R1-108 (TC-R1-108-84), in Chromium: a person makes a new drive in the console, from
// the draft of an old version to the public drive list. SA1 uses each form, accepts the results and
// sends; the real recorder records it; SA1 prepares, and SA2 approves and publishes. The console
// stack has no portal: the control operation `public-drives` reads the list of the portal.
import type { Page } from '@playwright/test';
import { control } from './control';
import { draftStaffPage, draftWorld, R } from './draft-world';
import { expect, test } from './fixtures';
import { expectNotice, hydrated, valueOf } from './master-world';

test.beforeEach(async ({ world }) => {
  await draftWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await draftWorld(world).reset();
});

const CODE = 'kp_cons_2027';
const NAMES = { en: 'KP Constable 2027', bn: 'কলকাতা পুলিশ কনস্টেবল ২০২৭' };
const POSTS = [
  { code: 'con', nameEn: 'Constable', nameBn: 'কনস্টেবল', total: '60' },
  { code: 'lcon', nameEn: 'Lady Constable', nameBn: 'লেডি কনস্টেবল', total: '12' },
];
// The seats of UR, SC, ST, OBC-A, OBC-B and EWS.
const SEATS = [
  ['24', '13', '4', '6', '4', '9'],
  ['6', '2', '1', '1', '1', '1'],
];

const main = (page: Page) => page.getByRole('main');
const field = (page: Page, id: string) => page.locator(`[id="${id}"]`);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => main(page).getByRole('link', { name, exact: true });

async function fill(page: Page, values: Readonly<Record<string, string>>): Promise<void> {
  for (const [id, value] of Object.entries(values)) await field(page, id).fill(value);
}

async function save(page: Page, name: string, notice: string): Promise<void> {
  await hydrated(page, name);
  await button(page, name).click();
  await expectNotice(page, notice);
}

// An action of the version page. The page then has the notice and the new state.
async function act(page: Page, name: string, notice: string, state: string): Promise<void> {
  await button(page, name).click();
  await page.waitForURL((url) => url.searchParams.get('notice') === notice);
  await expect(valueOf(page, 'State')).toHaveText(state);
}

const publicCodes = async (): Promise<string[]> =>
  (await control.publicDrives()).map(({ driveCode }) => driveCode);

test('TC-R1-108-84 a new drive goes from the draft to the public drive list', async ({
  browser,
  world,
}) => {
  test.setTimeout(240_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const sa2 = await draftStaffPage(browser, world, 'SA2');
  try {
    // The draft.
    await sa1.goto(`/drives/${R.code}/versions/${String(R.version)}`);
    await link(sa1, 'Make a draft from this version').click();
    await sa1.getByLabel('Drive code of the draft').fill(CODE);
    await button(sa1, 'Start the draft').click();
    await expectNotice(sa1, 'The draft is started.');
    await expect(valueOf(sa1, 'State')).toHaveText('Open');
    const draft = new URL(sa1.url()).pathname;

    // The basic data.
    await fill(sa1, {
      'names-nameEn': NAMES.en,
      'names-nameBn': NAMES.bn,
      'names-advertisementNo': 'KP/01/2027',
    });
    await save(sa1, 'Save the names', 'The names and the advertisement number are saved.');
    await fill(sa1, {
      'dates-opensAt': '2027-03-01T00:00:01',
      'dates-closesAt': '2027-03-30T23:59:59',
      'dates-ageReferenceDate-year': '2027',
    });
    await save(sa1, 'Save the dates', 'The dates are saved.');
    await fill(sa1, {
      'edit-window-opensAt': '2027-04-02T00:00:00',
      'edit-window-closesAt': '2027-04-08T23:59:59',
    });
    await save(sa1, 'Save the edit window', 'The edit window is saved.');
    for (const [index, post] of POSTS.entries()) {
      await hydrated(sa1, 'Add a post');
      await button(sa1, 'Add a post').click();
      await expect(field(sa1, `post-${String(index)}-code`)).toHaveValue('');
      const at = `post-${String(index)}`;
      await fill(sa1, {
        [`${at}-code`]: post.code,
        [`${at}-nameEn`]: post.nameEn,
        [`${at}-nameBn`]: post.nameBn,
        [`${at}-total`]: post.total,
      });
    }
    await save(sa1, 'Save the posts', 'The posts are saved.');
    await fill(sa1, { 'fee-1-applicationFee': '160' });
    await save(sa1, 'Save the fees', 'The fees are saved.');

    // The seats.
    await link(sa1, 'Open the seat matrix').click();
    await expect(sa1).toHaveURL(`${draft}/seat-matrix`);
    for (const [post, seats] of SEATS.entries()) {
      for (const [cell, value] of seats.entries()) {
        await field(sa1, `seat-${String(post)}-${String(cell)}-seats`).fill(value);
      }
    }
    await button(sa1, 'Save the seat matrix').last().click();
    await expectNotice(sa1, 'The seat matrix is saved.');
    await expect(main(sa1)).toContainText('The check found no error in the seat matrix.');
    await link(sa1, 'Back to the draft').click();

    // The results of the new dates and fees.
    await link(sa1, 'Open the page of the send').click();
    await expect(main(sa1)).toContainText('The check did not pass');
    await expect(button(sa1, 'Send the draft')).toHaveCount(0);
    await link(sa1, 'Open the changed results').click();
    await field(sa1, 'accept-reason').fill('Order 12/2026: new dates and fees');
    await sa1.getByRole('button', { name: /^Accept all [0-9]+ results$/ }).click();
    await expectNotice(sa1, 'The results are accepted.');

    // The send: no database yet, so an operator makes it first.
    await link(sa1, 'Open the page of the send').click();
    await expect(main(sa1)).toContainText('The check passed');
    await expect(main(sa1)).toContainText(`create-drive ${CODE}`);
    await control.createDrive(CODE);
    await sa1.reload();
    await expect(main(sa1)).toContainText('The database of the drive is ready.');
    await field(sa1, 'send-reason').fill('Order 12/2026');
    await button(sa1, 'Send the draft').click();
    await expect(sa1).toHaveURL(`${draft}?notice=send-saved`);
    await expect(valueOf(sa1, 'State')).toHaveText('Sent for the record');
    await expect(main(sa1)).toContainText('The draft waits for the record');

    // The record.
    expect(await drafts.recordNow()).toMatchObject({ kind: 'done', state: 'recorded' });
    await link(sa1, 'Show the state again').click();
    await expect(sa1).toHaveURL(draft);
    await expect(valueOf(sa1, 'State')).toHaveText('Recorded');
    await expect(main(sa1)).toContainText('The draft is recorded');
    await link(sa1, 'Open version 1').click();
    const version = `/drives/${CODE}/versions/1`;
    await expect(sa1).toHaveURL(version);
    await expect(valueOf(sa1, 'State')).toHaveText('Recorded');
    await expect(main(sa1)).toContainText('This version comes from version 1 of kp_cons_2024.');

    // SA1 changed the draft: only another person can approve.
    await act(sa1, 'Prepare for publish', 'prepared', 'Prepared');
    await expect(button(sa1, 'Approve')).toHaveCount(0);
    await sa2.goto(version);
    await act(sa2, 'Approve', 'approved', 'Approved');
    expect(await publicCodes()).not.toContain(CODE);
    await link(sa2, 'Publish').click();
    await expect(sa2).toHaveURL(`${version}/publish`);
    await act(sa2, 'Publish', 'published', 'Published');

    const drives = await control.publicDrives();
    const found = drives.find(({ driveCode }) => driveCode === CODE);
    expect(found).toMatchObject({ version: 1, names: NAMES });
    expect(new Date(found?.opensAt ?? '').toISOString()).toBe('2027-02-28T18:30:01.000Z');
    expect(new Date(found?.closesAt ?? '').toISOString()).toBe('2027-03-30T18:29:59.000Z');
  } finally {
    for (const page of [sa1, sa2]) await page.context().close();
  }
});
