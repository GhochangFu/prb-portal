// The accept of the changed results and the send of a configuration draft (R1-108 Task 21), in
// Chromium: the code of the second factor with a script and with none (TC-R1-108-105), and a draft
// whose source is not the last version (-110). The accept and the cancel run against the real admin
// group too.
import type { Page } from '@playwright/test';
import { guardOff } from './candidate-seed';
import { control } from './control';
import { DRAFTS, draftStaffPage, draftWorld, R, S1 } from './draft-world';
import { expect, test } from './fixtures';
import { expectNotice, valueOf } from './master-world';
import { T0 } from './ports';
import type { World } from './world';

test.beforeEach(async ({ world }) => {
  await draftWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await draftWorld(world).reset();
});

const REASON = 'Order 12/2026: <b>KP</b> "constable"';
const NO_ACCESS = 'You do not have access to this page';
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).first();
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

const requestsOf = (world: World, draft: string) =>
  world.central(async (c) => {
    const { rows } = await c.query<{ state: string; reason: string }>(
      'select state, reason from public.drive_config_record_request where draft_id = $1 order by requested_at',
      [draft],
    );
    return rows;
  });

for (const javaScriptEnabled of [true, false]) {
  const script = javaScriptEnabled ? 'with' : 'with no';
  test(`TC-R1-108-105 an old code: the page asks for a new one and keeps the reason, ${script} script`, async ({
    browser,
    world,
  }) => {
    test.setTimeout(180_000);
    const drafts = draftWorld(world);
    await drafts.open();
    const page = await draftStaffPage(browser, world, 'SA1', { javaScriptEnabled });
    const urls: string[] = [];
    page.on('request', (request) => urls.push(request.url()));
    try {
      const id = await drafts.startDraft(page, R, 'kp_cons_2027');
      // The code of the sign-in is 6 minutes old.
      await control.clock((await control.now()) + 360_000);
      await page.goto(`${DRAFTS}/${id}`);
      await link(page, 'Open the page of the send').click();
      await expect(heading(page)).toHaveText('Send the draft');
      await expect(page.getByRole('main')).toContainText('The check passed');

      // No reason: the error is at the field.
      await press(page, 'Send the draft');
      await expect(page.locator('[id="send-reason"]')).toHaveAttribute('aria-invalid', 'true');
      await expect(page).toHaveTitle(/^Error: /);

      await page.locator('[id="send-reason"]').fill(REASON);
      await press(page, 'Send the draft');
      const main = page.getByRole('main');
      const code = page.getByLabel('Code of your authenticator app');
      const expectCodePage = async (error: string): Promise<void> => {
        await expect(main.getByRole('listitem')).toHaveText([
          `Code of your authenticator app: ${error}`,
        ]);
        await expect(heading(page)).toHaveText('The draft is not sent');
        await expect(main.getByRole('cell')).toHaveText([REASON]);
        await expect(main).not.toContainText(NO_ACCESS);
        await expect(code).toBeVisible();
        await expect(code).toHaveValue('');
        expect(await requestsOf(world, id)).toEqual([]);
      };
      await expectCodePage(
        'Your last code is older than 5 minutes. Enter the 6-digit code from your authenticator app',
      );

      const good = await world.code('SA1');
      const wrong = good === '000000' ? '111111' : '000000';
      await code.fill(wrong);
      await press(page, 'Send');
      await expectCodePage(
        'The code is not correct. Enter the 6-digit code from your authenticator app.',
      );

      await code.fill(good);
      await press(page, 'Send');
      await expect(page).toHaveURL(`${DRAFTS}/${id}?notice=send-saved`);
      await expect(main).toContainText('The draft waits for the record');
      expect(await requestsOf(world, id)).toEqual([{ state: 'queued', reason: REASON }]);
      for (const url of urls) {
        for (const typed of ['12/2026', '12%2F2026', 'Order', good, wrong]) {
          expect(url).not.toContain(typed);
        }
      }

      // The cancel against the real admin group (TC-R1-108-106).
      await press(page, 'Cancel the send');
      await expect(page).toHaveURL(`${DRAFTS}/${id}?notice=cancel-saved`);
      await expect(
        main.getByText('The send is cancelled. The draft is open again.', { exact: true }),
      ).toBeVisible();
      await expect(valueOf(page, 'State')).toHaveText('Open');
      expect(await requestsOf(world, id)).toEqual([{ state: 'cancelled', reason: REASON }]);
    } finally {
      await page.context().close();
    }
  });
}

test('TC-R1-108-68 (console) a person accepts 1 result, then all others, with a reason', async ({
  browser,
  world,
}) => {
  test.setTimeout(180_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const id = await drafts.startDraft(page, R, 'kp_cons_2027');
    const draft = `${DRAFTS}/${id}`;
    await page.goto(draft);
    await page.locator('[id="fee-1-applicationFee"]').fill('160');
    await press(page, 'Save the fees');
    await expectNotice(page, 'The fees are saved.');
    await link(page, 'Open the changed results').click();
    await expect(heading(page)).toHaveText('Changed results');
    const boxes = page.getByRole('checkbox');
    await expect(boxes).toHaveCount(150);
    const table = page.getByRole('table', { name: 'Changed results' });
    // 150 or 160 rupees, and 20 rupees of the processing fee.
    await expect(table.getByText('old result ₹170, new result ₹180')).toHaveCount(150);

    await page.locator('[id="accept-reason"]').fill('Order 12/2026');
    await press(page, 'Accept the selected results');
    await expect(page.getByRole('main').getByRole('alert')).toBeFocused();
    await expect(page.getByRole('link', { name: 'Select 1 or more results' })).toBeVisible();
    await expect(page.locator('[id="accept-reason"]')).toHaveValue('Order 12/2026');

    await boxes.first().check();
    await press(page, 'Accept the selected results');
    await expect(page).toHaveURL(`${draft}/results?notice=accept-saved`);
    await expectNotice(page, 'The results are accepted.');
    await expect(boxes).toHaveCount(149);

    await page.locator('[id="accept-reason"]').fill('Order 13/2026');
    await press(page, 'Accept all 149 results');
    await expectNotice(page, 'The results are accepted.');
    await expect(boxes).toHaveCount(0);
    await expect(page.getByRole('main')).toContainText(
      'Each test candidate has the expected result.',
    );
    const events = await world.auditEvents('drive_config_draft.results_accepted');
    expect(events.map((event) => event.reason)).toEqual(['Order 12/2026', 'Order 13/2026']);
    await link(page, 'Open the page of the send').click();
    await expect(page.getByRole('main')).toContainText('The check passed');
  } finally {
    await page.context().close();
  }
});

test('TC-R1-108-110 the draft page and the send page name the versions that the draft does not contain', async ({
  browser,
  world,
}) => {
  test.setTimeout(180_000);
  const drafts = draftWorld(world);
  // drivesWorld() with no edited version: kp_si_2023 has version 1 only, so that version 2 comes
  // after the start of the draft (kp_cons_2024 has 3 versions from the start).
  await control.clock(T0);
  await world.drivesWorld();
  const drive = S1.code;
  const page = await draftStaffPage(browser, world, 'SA1');
  const main = page.getByRole('main');
  try {
    const own = `${DRAFTS}/${await drafts.startDraft(page, { code: drive, version: 1 }, drive)}`;
    await world.recordEdited(drive, 2, 'SM2');
    await page.goto(own);
    await press(page, 'Bring to version 3');
    await expect(page).toHaveURL(`${own}?notice=next-version-saved`);
    await expect(main).toContainText('The draft has the next version number now.');
    await expect(valueOf(page, 'Version')).toHaveText('3');
    for (const path of [own, `${own}/send`]) {
      await page.goto(path);
      await expect(main).toContainText(
        'This draft comes from version 1. It does not contain the changes of version 2.',
      );
      await expect(page.getByRole('button', { name: /^Bring to version/ })).toHaveCount(0);
    }
    await expect(page.getByRole('button', { name: 'Send the draft', exact: true })).toBeVisible();
    await link(page, 'Compare version 1 and version 2').click();
    await expect(page).toHaveURL(`/drives/${drive}/compare?from=1&to=2`);
    await expect(main.getByRole('table').first()).toBeVisible();

    // The command recorded version 1 of the new drive while the draft was open.
    const code = 'kp_cons_2027';
    const other = `${DRAFTS}/${await drafts.startDraft(page, R, code)}`;
    await control.createDrive(code);
    await guardOff((c) =>
      c.query(
        "insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) select $1, 1, content_hash, content, $1 || '.v1' from public.drive_config_version where drive_code = $2 and version = 1",
        [code, R.code],
      ),
    );
    for (const path of [other, `${other}/send`]) {
      await page.goto(path);
      await expect(main).toContainText(
        'Version 1 of this drive exists now. Discard this draft and start a new one from version 1.',
      );
      await expect(page.getByRole('button', { name: /^Bring to version/ })).toHaveCount(0);
    }
    await page.goto(other);
    await expect(main.getByRole('link', { name: 'Open version 1', exact: true })).toHaveAttribute(
      'href',
      `/drives/${code}/versions/1`,
    );
  } finally {
    await page.context().close();
  }
});
