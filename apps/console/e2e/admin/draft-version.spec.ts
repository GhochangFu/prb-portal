// The version page of a version from a draft (R1-108 Task 22), in Chromium: the writer who cannot
// approve (TC-R1-108-113), the files for git (-118, -86) and an old source (-125). The send, the
// record and the publish run against the real admin group and the real recorder.
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import { control } from './control';
import { saveByApi } from './draft-pages';
import { DRAFTS, draftStaffPage, draftWorld, R, S1, type DraftSource } from './draft-world';
import { expect, test } from './fixtures';
import { valueOf } from './master-world';

test.describe.configure({ timeout: 240_000 });
test.beforeEach(async ({ world }) => {
  await draftWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await draftWorld(world).reset();
});

const NEW_CODE = 'kp_cons_2027';
const DOWNLOADED = 'drive_config.file_downloaded';
const CHANGED_DRAFT =
  'You changed or sent the draft of this version. Another person must approve it.';
const NO_APPROVER =
  'No active super admin can approve this version, because each one prepared it or changed its draft. Another super admin account is necessary.';
const GIT_NOTE =
  'The technical team adds these files to git after the publish. The publish does not wait for it.';

const main = (page: Page) => page.getByRole('main');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function press(page: Page, name: string, notice: string): Promise<void> {
  await button(page, name).click();
  await page.waitForURL((url) => url.searchParams.get('notice') === notice);
}

test('TC-R1-108-113 a person who changed the draft sees why there is no approve', async ({
  browser,
  world,
}) => {
  const drafts = draftWorld(world);
  await drafts.open();
  await control.createDrive(NEW_CODE);
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const sa2 = await draftStaffPage(browser, world, 'SA2');
  const sa3 = await draftStaffPage(browser, world, 'SA3');
  try {
    // SA1 starts and sends the draft; each writer changes the names.
    const recorded = async (
      source: DraftSource,
      code: string,
      version: number,
      writers: Page[],
    ): Promise<string> => {
      const id = await drafts.startDraft(sa1, source, code);
      for (const [index, writer] of writers.entries()) {
        await saveByApi(writer, `${DRAFTS}/${id}`, {
          revision: index + 1,
          part: 'names',
          names: {
            nameEn: `Constable ${String(index)}`,
            nameBn: 'কনস্টেবল ২০২৭',
            advertisementNo: 'KP/01/2027',
          },
        });
      }
      await drafts.send(sa1, id, 'Order 12/2026');
      expect(await drafts.recordNow()).toMatchObject({ kind: 'done', state: 'recorded' });
      const path = `/drives/${code}/versions/${String(version)}`;
      await sa1.goto(path);
      await press(sa1, 'Prepare for publish', 'prepared');
      return path;
    };
    const expectNoDecision = async (path: string): Promise<void> => {
      await sa2.goto(path);
      await expect(valueOf(sa2, 'State')).toHaveText('Prepared');
      await expect(main(sa2)).toContainText(CHANGED_DRAFT);
      await expect(button(sa2, 'Approve')).toHaveCount(0);
      await expect(button(sa2, 'Refuse')).toHaveCount(0);
      await expectNoAxeViolations(sa2);
    };

    // SA3 is left.
    const first = await recorded(R, NEW_CODE, 1, [sa2]);
    await expectNoDecision(first);
    await expect(main(sa2)).not.toContainText(NO_APPROVER);
    await sa3.goto(first);
    await expect(button(sa3, 'Approve')).toBeVisible();

    // Each active super admin wrote the draft.
    const second = await recorded(S1, S1.code, 3, [sa2, sa3]);
    await expectNoDecision(second);
    await expect(main(sa2)).toContainText(NO_APPROVER);
    await sa1.goto(second);
    await expect(main(sa1)).toContainText(NO_APPROVER);
  } finally {
    for (const page of [sa1, sa2, sa3]) await page.context().close();
  }
});

test('TC-R1-108-118 the publish does not wait for git, and each state has the 3 files', async ({
  browser,
  world,
}) => {
  const drafts = draftWorld(world);
  await drafts.open();
  await control.createDrive(NEW_CODE);
  const path = `/drives/${NEW_CODE}/versions/1`;
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const sa2 = await draftStaffPage(browser, world, 'SA2');
  const file = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
  const expectFiles = async (page: Page, state: string): Promise<void> => {
    await page.goto(path);
    await expect(valueOf(page, 'State')).toHaveText(state);
    for (const [name, href] of [
      ['Download v1.json', 'config'],
      ['Download v1.candidates.json', 'candidates'],
      ['Download open-points.json', 'open-points'],
    ] as const) {
      await expect(file(page, name)).toHaveAttribute('href', `${path}/files/${href}`);
    }
    await expect(main(page)).toContainText(GIT_NOTE);
    await expect(main(page)).not.toContainText(/(is|are) in git/);
  };
  try {
    await drafts.send(sa1, await drafts.startDraft(sa1, R, NEW_CODE), 'Order 12/2026');
    expect(await drafts.recordNow()).toMatchObject({ kind: 'done', state: 'recorded' });
    await expectFiles(sa1, 'Recorded');
    await press(sa1, 'Prepare for publish', 'prepared');
    await expectFiles(sa2, 'Prepared');
    await press(sa2, 'Approve', 'approved');
    await expectFiles(sa2, 'Approved');
    await sa2.getByRole('link', { name: 'Publish', exact: true }).click();
    await sa2.waitForURL(`${path}/publish`);
    await expect(main(sa2)).not.toContainText(/\bgit\b/);
    await press(sa2, 'Publish', 'published');
    await expectFiles(sa2, 'Published');
    await expectNoAxeViolations(sa2);
    expect(await world.auditCount(DOWNLOADED)).toBe(0);

    // The file in the browser is the recorded content (TC-R1-108-86).
    const wait = sa2.waitForEvent('download');
    await file(sa2, 'Download v1.json').click();
    const download = await wait;
    expect(download.suggestedFilename()).toBe('v1.json');
    const text = await readFile(await download.path(), 'utf8');
    const [row] = await world.central(async (c) => {
      const answer = await c.query<{ content: string }>(
        'select content from public.drive_config_version where drive_code = $1 and version = 1',
        [NEW_CODE],
      );
      return answer.rows;
    });
    expect(JSON.parse(text)).toEqual(JSON.parse(row?.content ?? ''));
    expect(await world.auditCount(DOWNLOADED)).toBe(1);
  } finally {
    for (const page of [sa1, sa2]) await page.context().close();
  }
});

test('TC-R1-108-86 (browser) a PRB admin gets a file; a PRB user and no login do not', async ({
  browser,
  page: anonymous,
  world,
}) => {
  await draftWorld(world).open();
  const url = `/drives/${R.code}/versions/1/files/config`;
  const pa1 = await draftStaffPage(browser, world, 'PA1');
  const pu1 = await draftStaffPage(browser, world, 'PU1');
  try {
    const good = await pa1.request.get(url, { maxRedirects: 0 });
    expect(good.status()).toBe(200);
    expect(good.headers()['cache-control']).toBe('no-store');
    expect(good.headers()['x-content-type-options']).toBe('nosniff');
    expect(good.headers()['content-disposition']).toBe('attachment; filename="v1.json"');
    const unknown = await pa1.request.get(`/drives/${R.code}/versions/99/files/config`);
    expect(unknown.status()).toBe(404);
    expect((await pu1.request.get(url, { maxRedirects: 0 })).status()).toBe(403);
    const signedOut = await anonymous.request.get(url, { maxRedirects: 0 });
    expect(signedOut.status()).toBe(303);
    expect(signedOut.headers().location).toContain('/sign-in');
    expect(await world.auditCount(DOWNLOADED)).toBe(1);
  } finally {
    for (const page of [pa1, pu1]) await page.context().close();
  }
});

test('TC-R1-108-125 (browser) the version page names the versions that it does not contain', async ({
  browser,
  world,
}) => {
  const drafts = draftWorld(world);
  await drafts.open();
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const pa1 = await draftStaffPage(browser, world, 'PA1');
  try {
    const id = await drafts.startDraft(sa1, R, R.code);
    await drafts.send(sa1, id, 'Order 12/2026');
    expect(await drafts.recordNow()).toMatchObject({ kind: 'done', state: 'recorded' });
    for (const page of [sa1, pa1]) {
      await page.goto(`/drives/${R.code}/versions/4`);
      await expect(main(page)).toContainText('This version comes from version 1 of kp_cons_2024.');
      await expect(main(page)).toContainText('It does not contain the changes of versions 2 to 3.');
      await page.goto(`/drives/${R.code}/versions/3`);
      await expect(main(page)).not.toContainText('This version comes from');
    }
    await sa1.goto(`/drives/${R.code}/versions/4`);
    await expectNoAxeViolations(sa1);
    await sa1.getByRole('link', { name: 'Compare version 1 and version 3', exact: true }).click();
    await expect(sa1).toHaveURL(`/drives/${R.code}/compare?from=1&to=3`);
    await expect(main(sa1).getByRole('table').first()).toBeVisible();
  } finally {
    for (const page of [sa1, pa1]) await page.context().close();
  }
});
