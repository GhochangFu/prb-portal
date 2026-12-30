// R1-151 point 3 in the browser, with the services: a server of the portal with the setting
// PORTAL_BENGALI off, on its own origin. A cookie has no port, so the session of the services works
// there. The candidates are invented.
import { findReflowProblems } from '@prb/ui/testing';
import type { Page } from '@playwright/test';
import { logInOnPage } from '../account/flows';
import { expectNoBengaliOption } from '../bengali-off';
import { allowAxeTime, axeViolations, V1280, V390 } from '../helpers';
import { type NextProcess, startNext } from '../next-process';
import { ADDR_PLAIN } from './drives/area-world';
import { expect, GUIDE_DRIVE, putGuide, T_GUIDE, test } from './drives/guide-world';
import { API_PORT, FILES_ORIGIN, OTP_PORT, type StartedProxy, startProxy } from './proxy';
import { E2E_GUIDES_DIR } from '../guides-dir';
import { A1, ORIGIN } from './world';

const PROXY_PORT = 3115;
const NEXT_PORT = 3116;
const OFF = `http://localhost:${String(PROXY_PORT)}`;

let server: NextProcess | undefined;
let proxy: StartedProxy | undefined;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(60_000);
  const started = startNext('start', NEXT_PORT, {
    CANDIDATE_API_URL: `http://127.0.0.1:${String(API_PORT)}`,
    FILES_S3_PUBLIC_ENDPOINT: FILES_ORIGIN,
    PUBLIC_DRIVES_COPY_SECONDS: '0',
    GUIDES_DIR: E2E_GUIDES_DIR,
    PORTAL_BENGALI: '0',
  });
  server = started;
  await expect.poll(started.health, { timeout: 40_000 }).toBe(200);
  proxy = await startProxy(PROXY_PORT, {
    api: `http://127.0.0.1:${String(API_PORT)}`,
    otp: `http://127.0.0.1:${String(OTP_PORT)}`,
    portal: started.origin,
    originFor: { own: OFF, sent: ORIGIN },
  });
});

test.afterAll(async () => {
  await proxy?.close();
  await server?.stop();
});

/** The page of the server with the setting off, with the menu open on a phone. */
async function open(page: Page, path: string): Promise<void> {
  const answer = await page.goto(`${OFF}${path}`);
  expect(answer?.status(), path).toBe(200);
  const menu = page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) {
    await expect(async () => {
      if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
      await expect(menu).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
    }).toPass();
  }
}

for (const viewport of [V1280, V390]) {
  const width = viewport.width;

  test(`TC-R1-151-31 the Advertisements, 1 of them and its guide have no Bengali option (${String(width)} px)`, async ({
    page,
    drives,
    guideDrive,
  }) => {
    allowAxeTime();
    expect(guideDrive).toBe(GUIDE_DRIVE);
    await putGuide(['sign-up', 'photo']);
    await drives.setClock(T_GUIDE);
    await page.setViewportSize(viewport);
    for (const path of [
      '/',
      '/drives',
      `/drives/${GUIDE_DRIVE}`,
      `/drives/${GUIDE_DRIVE}/how-to-apply`,
    ]) {
      await open(page, path);
      await expectNoBengaliOption(page, path);
      expect(await page.evaluate(findReflowProblems, width), path).toEqual([]);
      expect(await axeViolations(page), path).toEqual([]);
    }
  });

  test(`TC-R1-151-32 the pages of a candidate have no Bengali option (${String(width)} px)`, async ({
    page,
    drives,
    area,
    guideDrive,
  }) => {
    allowAxeTime();
    await drives.setClock(new Date().toISOString());
    await area.cand(page, ADDR_PLAIN);
    await drives.setClock(T_GUIDE);
    await page.setViewportSize(viewport);
    for (const path of [
      '/dashboard',
      '/profile',
      '/drives',
      '/applications',
      '/admit-cards',
      `/drives/${guideDrive}/apply`,
      '/account/change-mobile',
    ]) {
      await open(page, path);
      expect(new URL(page.url()).pathname, path).toBe(path);
      await expectNoBengaliOption(page, path);
      expect(await page.evaluate(findReflowProblems, width), path).toEqual([]);
    }
  });
}

test('TC-R1-151-33 a Bengali address with no session ends on the English pages', async ({
  page,
  world,
}) => {
  await world.seedAccount(A1);
  await page.goto(`${OFF}/bn/profile`);
  await expect(page).toHaveURL(`${OFF}/log-in?returnTo=%2Fprofile`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.goto(`${OFF}/bn/log-in?returnTo=%2Fbn%2Fdashboard`);
  await expect(page).toHaveURL(`${OFF}/log-in?returnTo=%2Fbn%2Fdashboard`);
  await logInOnPage(page, A1.mobile, A1.password);
  await expect(page).toHaveURL(`${OFF}/dashboard`);
  await expectNoBengaliOption(page, 'after the log-in');
});

test('TC-R1-151-35 with the setting on, the language links go to the same page and back', async ({
  page,
  drives,
  area,
}) => {
  await drives.setClock(new Date().toISOString());
  await area.cand(page, ADDR_PLAIN);
  await page.setViewportSize(V1280);
  await page.goto(`${ORIGIN}/drives?page=2`);
  await page.locator('header a[hreflang="bn"]:visible').click();
  await expect(page).toHaveURL(`${ORIGIN}/bn/drives?page=2`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  await page.locator('header a[hreflang="en"]:visible').click();
  await expect(page).toHaveURL(`${ORIGIN}/drives?page=2`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
