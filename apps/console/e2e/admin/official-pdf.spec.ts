// The official PDF of an advertisement in the console (R1-131, TC-R1-131-33): SA1 uploads the PDF in
// the browser, SA2 opens and approves it, SA1 removes it. The public list has the PDF only between the
// approval and the removal. With R1_131_SCREENS the flow also takes the pictures of
// docs/ux/screens/r1-131 (its README has the command).
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listPublicPdfs } from '@prb/drive-config/read';
import { PDF } from '@prb/files/test-support';
import type { Browser, Page } from '@playwright/test';
import { PDF_TEXT } from '../../lib/official-pdf-view';
import { displayCookies, expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, UA } from './ports';
import type { SeedName, World } from './world';

const CODE = 'kp_cons_2024';
const PAGE = `/drives/${CODE}/official-pdf`;
const OUT = fileURLToPath(new URL('../../../../docs/ux/screens/r1-131/', import.meta.url));

async function signedIn(
  browser: Browser,
  world: World,
  name: SeedName,
  javaScriptEnabled = true,
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    javaScriptEnabled,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  await world.logIn(page, name);
  return page;
}

/** With R1_131_SCREENS: the page in Light and Dark at 2 widths. */
async function shoot(page: Page, name: string): Promise<void> {
  if ((process.env.R1_131_SCREENS ?? '') === '') return;
  await mkdir(OUT, { recursive: true });
  for (const theme of ['light', 'dark'] as const) {
    await page.context().addCookies(displayCookies({ theme }));
    for (const width of [1366, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(PAGE);
      await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.screenshot({
        path: join(OUT, `console-${name}-${theme}-${String(width)}.png`),
        fullPage: true,
      });
    }
  }
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('TC-R1-131-33 upload, approve and remove the official PDF', async ({
  browser,
  world,
  connections,
}) => {
  test.setTimeout(180_000);
  await world.drivesWorld();
  const publicPdfs = async () => (await listPublicPdfs(connections.appDb)).length;

  // SA1 finds the page from the drive, and a wrong file gives a message.
  const sa1 = await signedIn(browser, world, 'SA1');
  await sa1.goto(`/drives/${CODE}`);
  await sa1.getByRole('link', { name: PDF_TEXT.link }).click();
  await expect(sa1.getByRole('heading', { level: 1 })).toHaveText(PDF_TEXT.title);
  await expect(sa1.getByText(PDF_TEXT.publicNone)).toBeVisible();
  await expectNoAxeViolations(sa1);
  await shoot(sa1, 'empty');
  const file = sa1.getByLabel(PDF_TEXT.fileLabel);
  await file.setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await button(sa1, PDF_TEXT.upload).click();
  await expect(sa1.locator('.rb-errsum')).toContainText('not a PDF');
  await expectNoAxeViolations(sa1);
  // A PDF by its name only: the check of the stored file refuses it, and the form still works.
  const mimeType = 'application/pdf';
  await file.setInputFiles({ name: 'a.pdf', mimeType, buffer: Buffer.alloc(2_000, 'x') });
  await button(sa1, PDF_TEXT.upload).click();
  await expect(sa1.locator('.rb-errsum')).toContainText('not a PDF');
  await file.setInputFiles({ name: 'a.pdf', mimeType, buffer: Buffer.from(PDF(2_000_000)) });
  await button(sa1, PDF_TEXT.upload).click();
  await sa1.waitForURL(`**${PAGE}?notice=uploaded`);
  await expect(sa1.getByText(PDF_TEXT.ownUpload).first()).toBeVisible();
  await expect(button(sa1, PDF_TEXT.approve)).toHaveCount(0);
  await expectNoAxeViolations(sa1);
  await shoot(sa1, 'waiting-uploader');
  expect(await publicPdfs()).toBe(0);

  // SA2 opens the file and approves it, with no JavaScript in the browser.
  const sa2 = await signedIn(browser, world, 'SA2', false);
  await sa2.goto(PAGE);
  const download = sa2.waitForEvent('download');
  await sa2.getByRole('link', { name: PDF_TEXT.open }).click();
  expect((await download).suggestedFilename()).toBe(`${CODE}.pdf`);
  const approver = await signedIn(browser, world, 'SA3');
  await approver.goto(PAGE);
  await expectNoAxeViolations(approver);
  await shoot(approver, 'waiting-approver');
  await button(sa2, PDF_TEXT.approve).click();
  await sa2.waitForURL(`**${PAGE}?notice=approved`);
  expect(await publicPdfs()).toBe(1);
  await shoot(approver, 'public');

  // SA1 removes it: first with no reason.
  await sa1.goto(PAGE);
  await button(sa1, PDF_TEXT.removePublic).click();
  await expect(sa1.locator('.rb-errsum')).toBeVisible();
  await expectNoAxeViolations(sa1);
  await sa1.getByLabel(PDF_TEXT.removePublicReason).fill('A page is missing');
  await button(sa1, PDF_TEXT.removePublic).click();
  await sa1.waitForURL(`**${PAGE}?notice=removed`);
  await expect(sa1.getByText('A page is missing')).toBeVisible();
  await expect(sa1.getByText(PDF_TEXT.publicNone)).toBeVisible();
  await expectNoAxeViolations(sa1);
  await shoot(sa1, 'removed');
  expect(await publicPdfs()).toBe(0);

  // The session ends while the form is open: a link to the sign-in (TC-R1-131-32).
  await sa1.context().clearCookies();
  await file.setInputFiles({ name: 'a.pdf', mimeType, buffer: Buffer.from(PDF(2_000)) });
  await button(sa1, PDF_TEXT.upload).click();
  await expect(sa1.getByRole('link', { name: PDF_TEXT.signIn, exact: true })).toBeVisible();
  for (const page of [sa1, sa2, approver]) await page.context().close();
});
