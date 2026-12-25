// The link to the official PDF on the public page of an advertisement (R1-131, TC-R1-131-28): a person
// with no log-in downloads the PDF, also with no JavaScript. With R1_131_SCREENS=1 this file also takes
// the pictures of docs/ux/screens/r1-131 (its README has the command).
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createFileStore, loadFilesConfig, newObjectKey } from '@prb/files';
import { PDF } from '@prb/files/test-support';
import { t } from '@prb/ui';
import { axeViolations, setDisplayCookies } from '../../helpers';
import { asAdmin } from '../drives/submit-world';
import { readState } from '../state';
import { ORIGIN } from '../world';
import { C1, expect, test } from './home-world';

const CODE = 'wbp_si_2024';
const PATH = `/drives/${CODE}`;
const FOLDER = fileURLToPath(new URL('../../../../../docs/ux/screens/r1-131/', import.meta.url));
const FILE = Buffer.from(PDF(2_000_000));

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

const clear = (): Promise<unknown> =>
  asAdmin('prb_central', async (c) => {
    await c.query('set session_replication_role = replica');
    await c.query('delete from public.drive_official_pdf');
  });

// The PDF in the store and its row in the state `public`. No row goes through a trigger or a check of
// a person (a test set-up).
async function publishPdf(): Promise<void> {
  const store = createFileStore(
    loadFilesConfig({
      NODE_ENV: 'test',
      FILES_S3_BUCKET: setting('PRB_E2E_FILES_BUCKET'),
      FILES_S3_ENDPOINT: setting('PRB_E2E_FILES_ENDPOINT'),
      FILES_S3_PUBLIC_ENDPOINT: setting('PRB_E2E_FILES_ENDPOINT'),
      FILES_S3_REGION: setting('PRB_E2E_FILES_REGION'),
      FILES_S3_ACCESS_KEY_ID: setting('PRB_E2E_FILES_ROOT_ID'),
      FILES_S3_SECRET_ACCESS_KEY: setting('PRB_E2E_FILES_ROOT_SECRET'),
    }),
  );
  const objectKey = newObjectKey(CODE);
  const uploadId = objectKey.split('/').at(-1);
  await store.put(objectKey, FILE, 'application/pdf');
  await asAdmin('prb_central', async (c) => {
    await c.query('set session_replication_role = replica');
    await c.query(
      "insert into public.drive_official_pdf (drive_code, upload_id, object_key, size_bytes, sha256, state, uploaded_by, issued_at, checked_at, approved_by, approved_at) values ($1, $2, $3, $4, $5, 'public', gen_random_uuid(), now(), now(), gen_random_uuid(), '2024-03-01T05:30:00Z')",
      [CODE, uploadId, objectKey, FILE.length, createHash('sha256').update(FILE).digest('base64')],
    );
  });
}

test.beforeEach(clear);
test.afterEach(clear);

test('TC-R1-131-28 a person downloads the official PDF, also with no JavaScript', async ({
  browser,
  drives,
}) => {
  await drives.setClock(C1);
  const own = await browser.newContext({ baseURL: ORIGIN });
  const page = await own.newPage();
  await page.goto(PATH);
  await expect(page.locator('.rb-ad-pdf')).toHaveCount(0);

  await publishPdf();
  for (const lang of ['en', 'bn'] as const) {
    for (const javaScriptEnabled of [true, false]) {
      const context = await browser.newContext({ baseURL: ORIGIN, javaScriptEnabled });
      const tab = await context.newPage();
      await tab.goto(lang === 'bn' ? `/bn${PATH}` : PATH);
      const link = tab.locator('a.rb-ad-pdf');
      await expect(link).toContainText(t(lang, 'advert.pdfLink'));
      const started = tab.waitForEvent('download');
      await link.click();
      const download = await started;
      expect(download.suggestedFilename()).toBe(`${CODE}.pdf`);
      expect((await readFile(await download.path())).equals(FILE)).toBe(true);
      if (javaScriptEnabled) expect(await axeViolations(tab)).toEqual([]);
      await context.close();
    }
  }

  // The PDF goes away while a page is open: its link goes back to the page, with a message.
  await page.goto(`/bn${PATH}`);
  const old = page.locator('a.rb-ad-pdf');
  await expect(old).toBeVisible();
  await clear();
  // The portal keeps a signed link for 20 s: ask with the other address until it has no link.
  await expect(async () => {
    const res = await page.request.get(`/bn${PATH}/official-pdf`, { maxRedirects: 0 });
    expect(res.headers().location).toContain('pdf=unavailable');
  }).toPass({ timeout: 30_000 });
  await old.click();
  await expect(page).toHaveURL(`${ORIGIN}/bn${PATH}?pdf=unavailable`);
  await expect(page.locator('main')).toContainText(t('bn', 'advert.pdfFailed'));
  expect(await axeViolations(page)).toEqual([]);
  await own.close();
});

if (process.env.R1_131_SCREENS === '1') {
  test('TC-R1-131-28 the pictures of the page', async ({ browser, drives }) => {
    test.setTimeout(120_000);
    await drives.setClock(C1);
    await publishPdf();
    for (const [name, path] of [
      ['advert', PATH],
      ['advert-bn', `/bn${PATH}`],
      ['advert-failed', `${PATH}?pdf=unavailable`],
    ] as const) {
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1366, 375]) {
          const context = await browser.newContext({
            viewport: { width, height: 800 },
            deviceScaleFactor: 2,
          });
          await setDisplayCookies(context, { theme }, ORIGIN);
          const page = await context.newPage();
          await page.goto(`${ORIGIN}${path}`);
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          await page.screenshot({
            path: `${FOLDER}${name}-${theme}-${String(width)}.png`,
            fullPage: true,
          });
          await context.close();
        }
      }
    }
  });
}
