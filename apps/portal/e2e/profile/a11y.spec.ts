// The accessibility of the profile screens (TC-R1-12-74): axe with the tags of R1-38 on each page
// and form in the 3 themes, and the reflow at 320 px with 120 % text (the check of TC-R1-38-76).
import { findReflowProblems } from '@prb/ui/testing';
import type { Page } from '@playwright/test';
import { axeViolations, setDisplayCookies, THEMES, V1280, V320 } from '../helpers';
import { ADDR1, A1, ORIGIN } from './world';
import { expect, test } from './fixtures';

// The read views and the edit forms (planner decision P15: ?edit=<section>).
const PAGES = [
  '/profile',
  '/bn/profile',
  '/profile?edit=personal',
  '/profile?edit=address',
  '/profile?edit=education',
  '/profile?edit=languages',
  '/profile?edit=aadhaar',
  '/profile?edit=aadhaar&remove=1',
];

// The address form with the 2 errors of TC-R1-12-68 (a): West Bengal, a district, no police
// station and a PIN code of 5 digits.
async function addressWithErrors(page: Page): Promise<void> {
  await page.goto('/profile?edit=address');
  const station = page.getByLabel('Police station');
  await expect(station).toHaveValue(ADDR1.policeStationCode);
  // R1-93 (owner answer Q7 b): the saved state West Bengal is locked (no state select).
  await page.getByLabel('District').selectOption({ label: 'Paschim Bardhaman' });
  await station.selectOption('');
  await page.getByLabel('PIN code').fill('71330');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('main').getByRole('alert').getByRole('heading')).toHaveText(
    'There are 2 problems',
  );
}

// The address form with another state (Assam): the district and the police station are text
// fields. R1-93 (owner answer Q7 b): the permanent state is locked, so the communication address
// has the other state.
async function addressInOtherState(page: Page): Promise<void> {
  await page.goto('/profile?edit=address');
  await expect(page.getByLabel('Police station').first()).toHaveValue(ADDR1.policeStationCode);
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  const communication = page.getByRole('group', { name: 'Address for communication' });
  await communication.getByLabel(/^State/).selectOption({ label: 'Assam' });
  await expect(communication.getByLabel('District')).toHaveAttribute('type', 'text');
  await expect(communication.getByLabel('Police station')).toHaveAttribute('type', 'text');
}

test.describe('the accessibility of the profile', () => {
  test('TC-R1-12-74 the profile pages have no axe violation and fit 320 px', async ({
    page,
    context,
    world,
  }) => {
    test.setTimeout(180_000);
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    await world.api(page).full();
    await page.setViewportSize(V1280);

    for (const theme of THEMES) {
      await setDisplayCookies(context, { theme }, ORIGIN);
      for (const path of PAGES) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        if (theme === 'light') {
          await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
        } else {
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        }
        // Each edit path shows its form.
        if (path.includes('edit='))
          await expect(page.getByRole('main').locator('form')).toHaveCount(1);
        expect.soft(await axeViolations(page), `${theme} ${path}`).toEqual([]);
      }
      await addressWithErrors(page);
      expect.soft(await axeViolations(page), `${theme} address with 2 errors`).toEqual([]);
      await addressInOtherState(page);
      expect.soft(await axeViolations(page), `${theme} address in Assam`).toEqual([]);
    }

    // 320 px with 120 % text.
    await setDisplayCookies(context, { theme: 'light', size: '120' }, ORIGIN);
    await page.setViewportSize(V320);
    for (const path of ['/profile', '/bn/profile']) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect.soft(width, `${path} scrollWidth`).toBeLessThanOrEqual(320);
      expect.soft(await page.evaluate(findReflowProblems, 320), path).toEqual([]);
    }
  });
});
