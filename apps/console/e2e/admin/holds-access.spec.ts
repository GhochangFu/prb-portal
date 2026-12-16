// The permission of the held-application pages in the browser (R1-68 Task 14, TC-R1-68-79): a PRB
// user has no menu link and gets the 403 page on each page; with no session the browser goes to
// the sign-in page. The hold row does not change.
import { expectNoAxeViolations } from '../helpers';
import { duplicateWorld } from './duplicate-world';
import { expect, test } from './fixtures';
import { HOLD_DRIVE, holdWorld } from './hold-world';
import { navLinks, signInInBrowser } from './pages';

test.afterEach(async ({ world, playwright }) => {
  await holdWorld(world, duplicateWorld(world, playwright)).reset();
});

const NO_ACCESS = 'You do not have access to this page';

test('TC-R1-68-79 a PRB user has no menu link and no page; no session goes to the sign-in page', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const holds = holdWorld(world, duplicateWorld(world, playwright));
  await holds.reset();
  const id = await holds.seedHold();
  const before = await holds.holdRow(id);
  await world.seed('PU4');
  await signInInBrowser(page, world, 'PU4');

  // The menu of PU4: Duplicate check, no Held applications.
  await expect(navLinks(page).filter({ hasText: 'Duplicate check' })).toHaveCount(1);
  await expect(navLinks(page).filter({ hasText: 'Held applications' })).toHaveCount(0);
  for (const path of [`/holds?drive=${HOLD_DRIVE}`, `/holds/${HOLD_DRIVE}/${id}`]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
    const text = await page.locator('body').innerText();
    for (const value of ['TN24000001', 'TN24000002', 'ANANYA MONDAL', 'ANANYA MANDAL']) {
      expect(text.includes(value), `${path} ${value}`).toBe(false);
    }
  }
  await test.step('axe on the 403 page', () => expectNoAxeViolations(page));

  // Sign out, then /holds with no session.
  const signOut = page.getByRole('banner').getByRole('link', { name: 'Sign out' });
  await expect(async () => {
    if (new URL(page.url()).pathname !== '/sign-out') await signOut.click();
    await expect(page).toHaveURL(/\/sign-out$/, { timeout: 1000 });
  }).toPass();
  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in\?notice=signed-out$/);
  await page.goto('/holds');
  await expect(page).toHaveURL(/\/sign-in\?/);
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe('/holds');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');

  expect(await holds.holdRow(id)).toEqual(before);
  expect(before?.status).toBe('open');
});
