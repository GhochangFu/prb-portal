// The Advertisements list in layout A (R1-62, revamp §6.5): the cards in 2 columns from 768 px,
// the compact sizes, the overall eligibility badge, and the guard that the profile screen keeps its
// sizes (TC-R1-62-30). Project `profile` (needs the services).
import { readFile } from 'node:fs/promises';
import { V1280 } from '../../helpers';
import { P1, T1, expect, test } from '../drives/drives-world';
import { readPageSizes, type PageSizes } from '../drives/sizes';

const SIZES = new URL('../baseline/r1-59-sizes.json', import.meta.url);

test.describe('the Advertisements list in layout A', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
  });

  test('TC-R1-62-30 guard: the profile screen keeps its present sizes', async ({
    page,
    drives,
  }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, P1);
    await page.goto('/profile');
    await page.getByRole('link', { name: 'Edit personal details', exact: true }).click();
    await expect(page).toHaveURL(/\?edit=personal#personal$/);
    await expect(page.locator('main form')).toBeVisible();
    const father = page.getByLabel("Father's name");
    await expect(father).toBeVisible();
    const sizes: PageSizes = await page.evaluate(readPageSizes);
    const baseline = JSON.parse(await readFile(SIZES, 'utf8')) as { profile: PageSizes };
    expect(sizes).toEqual(baseline.profile);
    await expect(page.locator('.rb-compact')).toHaveCount(0);
    expect(await father.evaluate((element) => element.getBoundingClientRect().height)).toBe(48);
  });
});
