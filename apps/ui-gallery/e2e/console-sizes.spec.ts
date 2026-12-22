// TC-R1-58-10: the console fixtures of the gallery keep the computed sizes of the tree before
// R1-58 (guard test: it passes on the unchanged tree). R1_58_RECORD=1 writes the baseline file.
import { expect, test } from '@playwright/test';
import { open, runAxe, V1280, type OpenOptions } from './helpers';
import { compareWithBaseline, readShellSizes, type ShellSizes } from './sizes';

const BASELINE = new URL('./baseline/console-shell.json', import.meta.url);

const PAGES: readonly { key: string; options: OpenOptions }[] = [
  { key: 'console-shell@1280', options: {} },
  { key: 'console-shell?signedOut=1@1280', options: { params: { signedOut: '1' } } },
];

test('TC-R1-58-10 the console fixtures keep the sizes of main, with no wave band', async ({
  page,
}) => {
  await page.setViewportSize(V1280);
  const record: Record<string, ShellSizes> = {};
  for (const { key, options } of PAGES) {
    await open(page, 'console-shell', options);
    record[key] = await page.evaluate(readShellSizes);
    const axe = await runAxe(page);
    expect(
      axe.violations.map((violation) => violation.id),
      key,
    ).toEqual([]);
  }
  compareWithBaseline(BASELINE, record);

  for (const [key, sizes] of Object.entries(record)) {
    expect(sizes.containerMax, key).toBe('1200px');
    expect(sizes.controlH, key).toBe('48px');
    expect(sizes.rootFontSize, key).toBe('16px');
    expect(sizes.headerPaddingBottom, key).toBe('0px');
    expect(sizes.portalCount, key).toBe(0);
    expect(sizes.rootClass, key).toBe('rb-root rb-console');
  }
  const signedIn = record['console-shell@1280'];
  expect(signedIn?.mainChildMaxWidth.length).toBeGreaterThan(0);
  for (const width of signedIn?.mainChildMaxWidth ?? []) expect(width).toBe('1200px');
});
