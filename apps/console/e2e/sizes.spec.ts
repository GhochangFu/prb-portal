// TC-R1-58-09 (signed out): /sign-in of the console keeps its computed sizes. R1-161 recorded them
// again (owner answer Q4: fields and buttons 36 px, on a phone 44 px). R1_58_RECORD=1 writes the
// baseline file.
import { expect, test } from '@playwright/test';
import { V1280, V390 } from './helpers';
import { compareWithBaseline, readShellSizes, type ShellSizes } from './sizes';

const BASELINE = new URL('./baseline/r1-58-sizes.json', import.meta.url);

test('TC-R1-58-09 the signed-out console keeps its recorded sizes', async ({ page }) => {
  const record: Record<string, ShellSizes> = {};
  for (const viewport of [V1280, V390]) {
    await page.setViewportSize(viewport);
    const response = await page.goto('/sign-in');
    expect(response?.status()).toBe(200);
    await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    record[`/sign-in@${String(viewport.width)}`] = await page.evaluate(readShellSizes);
  }
  compareWithBaseline(BASELINE, record);

  for (const [key, sizes] of Object.entries(record)) {
    expect(sizes.containerMax, key).toBe('1200px');
    expect(sizes.rootFontSize, key).toBe('14px');
    expect(sizes.headerPaddingBottom, key).toBe('0px');
    expect(sizes.portalCount, key).toBe(0);
    expect(sizes.rootClass, key).toBe('rb-root rb-console');
    const textInputs = sizes.controls.filter((control) =>
      /^input (text|email|password|) /.test(control.name),
    );
    expect(textInputs.length, key).toBeGreaterThan(0);
    for (const input of textInputs)
      expect(input.height, `${key} ${input.name}`).toBe(key.endsWith('@390') ? 44 : 36);
  }
});
