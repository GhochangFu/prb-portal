// TC-R1-58-09 (signed in): the dashboard of the console keeps its computed sizes after R1-58. The
// project `admin` needs Docker, so this test asserts the known values of the design (no recorded
// baseline file).
import { expect, test } from './fixtures';
import { signInInBrowser } from './pages';
import { V1280, V390 } from '../helpers';
import { readShellSizes } from '../sizes';

test('TC-R1-58-09 the dashboard keeps the sizes of main', async ({ page, world }) => {
  await world.seedST();
  await world.seed('PA1');
  await signInInBrowser(page, world, 'PA1');
  for (const viewport of [V1280, V390]) {
    await page.setViewportSize(viewport);
    await page.goto('/dashboard?drive=kpsi26');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
    const sizes = await page.evaluate(readShellSizes);
    const key = `/dashboard@${String(viewport.width)}`;
    expect(sizes.containerMax, key).toBe('1200px');
    expect(sizes.controlH, key).toBe('48px');
    expect(sizes.portalCount, key).toBe(0);
    expect(sizes.headerPaddingBottom, key).toBe('46px');
    expect(sizes.rootClass, key).toContain('rb-console');
    expect(sizes.mainChildMaxWidth.length, key).toBeGreaterThan(0);
    for (const width of sizes.mainChildMaxWidth) expect(width, key).toBe('1200px');
  }
});
