// TC-R1-58-09 (signed in): the dashboard of the console has the sizes of R1-161 (owner answer Q4:
// fields and buttons 36 px, on a phone 44 px) and no style of the portal. The
// project `admin` needs Docker, so this test asserts the known values of the design (no recorded
// baseline file).
import { expect, test } from './fixtures';
import { signInInBrowser } from './pages';
import { V1280, V390 } from '../helpers';
import { readShellSizes } from '../sizes';

test('TC-R1-58-09 the dashboard has the sizes of the console', async ({ page, world }) => {
  await world.seedST();
  await world.seed('PA1');
  await signInInBrowser(page, world, 'PA1');
  for (const [viewport, height] of [
    [V1280, 36],
    [V390, 44],
  ] as const) {
    await page.setViewportSize(viewport);
    await page.goto('/dashboard?drive=kpsi26');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
    const sizes = await page.evaluate(readShellSizes);
    const key = `/dashboard@${String(viewport.width)}`;
    expect(sizes.containerMax, key).toBe('1200px');
    const controls = sizes.controls.filter(({ name }) => !name.startsWith('input hidden'));
    expect(controls.length, key).toBeGreaterThan(0);
    for (const control of controls) {
      expect(control.height, `${key} ${control.name}`).toBeGreaterThanOrEqual(height);
      expect(control.fontSize, `${key} ${control.name}`).toBe('14px');
    }
    expect(sizes.portalCount, key).toBe(0);
    expect(sizes.headerPaddingBottom, key).toBe('0px');
    expect(sizes.rootClass, key).toContain('rb-console');
    expect(sizes.mainChildMaxWidth.length, key).toBeGreaterThan(0);
    // The frame sets the width of the page. Only a form has its own limit (100% is the frame).
    for (const width of sizes.mainChildMaxWidth)
      expect(['none', '100%', '808px'], key).toContain(width);
  }
});
