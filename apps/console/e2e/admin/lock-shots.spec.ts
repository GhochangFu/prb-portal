// The screenshots of the account lock pages for the pull request (R1-116, TC-R1-116-49): 4 pages in
// Light and Dark, at 1366 px and at 375 px. The test writes the PNG files only when R1_116_SCREENS is
// set. The data is synthetic.
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { displayCookies } from '../helpers';
import { contactWorld, field, press, valueOf } from './contact-world';
import { expect, test } from './fixtures';
import { signedIn, transitionsDone } from './helpdesk-pages';
import { helpdeskWorld } from './helpdesk-world';

const WRITE = (process.env.R1_116_SCREENS ?? '') !== '';
const OUT = fileURLToPath(new URL('../../../../docs/ux/screens/r1-116/', import.meta.url));
const VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 375, height: 812 },
];

async function shot(page: Page, name: string, theme: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await transitionsDone(page);
  if (!WRITE) return;
  const width = String(page.viewportSize()?.width);
  await page.screenshot({ path: join(OUT, `${name}-${theme}-${width}.png`), fullPage: true });
}

test('TC-R1-116-49 each page of the screenshots opens', async ({ browser, world }) => {
  test.setTimeout(120_000);
  if (WRITE) await mkdir(OUT, { recursive: true });
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  await helpdeskWorld(world).kpsi26Config({
    opensAt: '2026-12-01T10:00:00+05:30',
    closesAt: '2026-12-28T22:00:00+05:30',
  });
  const page = await signedIn(browser, world, 'SA1');
  const base = '/contact-changes/candidates';
  try {
    await page.goto(`${base}/${ids.A2}/lock`);
    await field(page, 'Reason').fill('Account taken over, ticket 7120');
    await page.getByRole('checkbox', { name: 'I want to lock this account' }).check();
    await press(page, 'Lock this account');
    await expect(valueOf(page, 'Lock state')).toHaveText('Locked');
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies(displayCookies({ theme }));
        for (const [name, path, state] of [
          ['candidate', `${base}/${ids.A2}`, 'Locked'],
          ['lock', `${base}/${ids.A1}/lock`, 'Not locked'],
          ['locked', `${base}/${ids.A2}/lock?notice=locked`, 'Locked'],
        ] as const) {
          await page.goto(path);
          await expect(valueOf(page, 'Lock state')).toHaveText(state);
          await expect(page.getByRole('main').locator('button[type=submit]')).toBeEnabled();
          await shot(page, name, theme);
        }
        await page.goto(`${base}/${ids.A1}/lock`);
        await press(page, 'Lock this account');
        await expect(page.locator('.rb-errsum')).toBeFocused();
        await shot(page, 'errors', theme);
      }
    }
  } finally {
    await page.context().close();
  }

  // The README of the pictures names each file (when it is on, the pictures are new).
  if (WRITE) return;
  const pictures = (await readdir(OUT)).filter((file) => file.endsWith('.png'));
  expect(pictures).toHaveLength(16);
  const readme = await readFile(join(OUT, 'README.md'), 'utf8');
  for (const file of pictures) expect(readme, file).toContain(file);
});
