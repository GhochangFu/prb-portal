// The list, the start and the read only pages of the configuration drafts (R1-108 Task 7a), in
// Chromium: who sees them (TC-R1-108-54), the start from a version (TC-R1-108-47, first part) and
// the parts that a technical person must change (TC-R1-108-51).
import { DRAFTS, draftStaffPage, draftWorld, R, S1 } from './draft-world';
import { expect, test } from './fixtures';
import { expectNotice, valueOf } from './master-world';
import { tableOf, tableTexts } from './pages';

const NO_ACCESS = 'You do not have access to this page';
const CONTROLS = 'input, select, textarea, button, form';
const TECHNICAL =
  'A technical person must change the rules, the form fields, the documents and the declarations until the full editor (R1-30) is built.';
const START = `${DRAFTS}/new?drive=${R.code}&version=${String(R.version)}`;
const MAKE = 'Make a draft from this version';

test.beforeEach(async ({ world }) => {
  await draftWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await draftWorld(world).reset();
});

test('TC-R1-108-47 (start) a super admin starts a draft from the version page', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  await draftWorld(world).open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    await page.goto('/drives');
    await page.getByRole('link', { name: 'Configuration drafts', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Configuration drafts');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('No open drafts');
    await expect(page.getByRole('main')).toContainText(MAKE);

    await page.goto(`/drives/${R.code}/versions/${String(R.version)}`);
    await page.getByRole('link', { name: MAKE, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Start a draft');
    const code = page.getByLabel('Drive code of the draft');
    await expect(code).toHaveValue(R.code);

    // A code that is not good: the error is beside the field, and the typed code is not in the URL.
    await code.fill('Kp-Cons');
    await page.getByRole('button', { name: 'Start the draft', exact: true }).click();
    await expect(page).toHaveURL(`${START}&error=code_invalid`);
    await expect(page).toHaveTitle(/^Error: Start a draft/);
    await expect(page.getByRole('main').getByRole('alert')).toBeFocused();
    await expect(code).toHaveAttribute('aria-invalid', 'true');

    await code.fill('kp_cons_2027');
    await page.getByRole('button', { name: 'Start the draft', exact: true }).click();
    await expect(page).toHaveURL(/\/drives\/config-drafts\/[0-9a-f-]{36}\?notice=started$/);
    await expectNotice(page, 'The draft is started.');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Draft of kp_cons_2027');
    await expect(valueOf(page, 'Drive code')).toHaveText('kp_cons_2027');
    await expect(valueOf(page, 'Version')).toHaveText('1');
    await expect(valueOf(page, 'Source')).toHaveText('kp_cons_2024 version 1');
    await expect(valueOf(page, 'Last writer')).toHaveText(world.seeded('SA1').name);
    await expect(valueOf(page, 'Last change')).toHaveText(/ IST$/);

    await page.goto(DRAFTS);
    const { rows } = await tableTexts(tableOf(page, 'Open drafts'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.[0]).toBe('kp_cons_2027');
    expect(rows[0]?.[4]).toBe(world.seeded('SA1').name);
    await page.getByRole('link', { name: 'kp_cons_2027', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Draft of kp_cons_2027');
  } finally {
    await page.context().close();
  }
});

test('TC-R1-108-54 a PRB admin only reads, a PRB user has no access, no login gives the sign-in', async ({
  browser,
  page,
  world,
}) => {
  test.setTimeout(180_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const id = await drafts.startDraft(sa1, R, 'kp_cons_2027');
  await sa1.context().close();
  const draft = `${DRAFTS}/${id}`;

  const pa1 = await draftStaffPage(browser, world, 'PA1');
  try {
    for (const path of [DRAFTS, draft, `${draft}/other-parts`]) {
      expect((await pa1.goto(path))?.status(), path).toBe(200);
      await expect(pa1.getByRole('main'), path).toContainText('kp_cons_2027');
      await expect(pa1.getByRole('main').locator(CONTROLS), path).toHaveCount(0);
      await expect(pa1.getByRole('main').locator('a[href*="/new"]'), path).toHaveCount(0);
    }
    await pa1.goto(draft);
    await expect(valueOf(pa1, 'Opening time (IST)')).toHaveText('1 March 2024, 12:00:01 am IST');
    await expect(valueOf(pa1, 'Closing time (IST)')).toHaveText('29 March 2024, 11:59:59 pm IST');
    await expect(valueOf(pa1, 'Fee row 2: application fee')).toHaveText('₹150');
    await pa1.goto(`/drives/${R.code}/versions/${String(R.version)}`);
    await expect(pa1.getByRole('heading', { level: 1 })).toHaveText('Version 1');
    await expect(pa1.getByRole('link', { name: MAKE, exact: true })).toHaveCount(0);
    expect((await pa1.goto(START))?.status()).toBe(403);
    await expect(pa1.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
  } finally {
    await pa1.context().close();
  }

  const pu1 = await draftStaffPage(browser, world, 'PU1');
  try {
    for (const path of [DRAFTS, draft, START]) {
      expect((await pu1.goto(path))?.status(), path).toBe(403);
      await expect(pu1.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
      await expect(pu1.locator('body')).not.toContainText('kp_cons');
    }
  } finally {
    await pu1.context().close();
  }

  for (const path of [DRAFTS, draft, START]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in\?/);
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
  }
});

test('TC-R1-108-51 the other parts are visible with their Bengali texts and have no input', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const id = await drafts.startDraft(page, S1, 'kp_si_2027');
    await drafts.addDocumentAndDeclaration(id);
    await page.goto(`${DRAFTS}/${id}`);
    await expect(page.getByText(TECHNICAL, { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Show the other parts', exact: true }).click();
    await expect(page).toHaveURL(`${DRAFTS}/${id}/other-parts`);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Other parts of the draft');
    await expect(page.getByText(TECHNICAL, { exact: true })).toBeVisible();

    for (const caption of [
      'Age bands',
      'Eligibility rules',
      'Form sections',
      'Form fields',
      'Documents',
      'Declarations',
      'Vertical seats',
      'Horizontal seats',
    ]) {
      const table = tableOf(page, caption);
      await expect(table, caption).toBeVisible();
      expect(await table.locator('tbody tr').count(), caption).toBeGreaterThan(0);
    }
    for (const caption of ['Form sections', 'Form fields', 'Documents', 'Declarations']) {
      const table = tableOf(page, caption);
      const rows = await table.locator('tbody tr').count();
      await expect(table.locator('tbody [lang="bn"]'), caption).toHaveCount(rows);
      await expect(table.locator('[lang="bn"]').first(), caption).toBeVisible();
    }
    // A field with its Bengali label, and a post of the matrix.
    await expect(
      tableOf(page, 'Form fields').getByText('জন্ম তারিখ', { exact: true }),
    ).toHaveAttribute('lang', 'bn');
    await expect(main.getByText('সাব-ইন্সপেক্টর', { exact: true }).first()).toBeVisible();
    await expect(main.locator(CONTROLS)).toHaveCount(0);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-108-54 (not found) a draft and a source that are not there give 404', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  await draftWorld(world).open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const none = `${DRAFTS}/00000000-0000-4000-8000-000000000000`;
    for (const path of [none, `${none}/other-parts`, `${DRAFTS}/none`]) {
      expect((await page.goto(path))?.status(), path).toBe(404);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Draft not found');
      await expect(page).toHaveTitle(/^Draft not found/);
    }
    for (const query of ['', `?drive=${R.code}&version=999`, "?drive=kp'--&version=1"]) {
      expect((await page.goto(`${DRAFTS}/new${query}`))?.status(), query).toBe(404);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Version not found');
    }
  } finally {
    await page.context().close();
  }
});
