// R1-96 (TC-R1-96-34, TC-R1-96-39): the signed-out console has a dark header and no wave band.
// R1-161 changed the colour (graphite in place of navy) and the sizes (36 px in place of 48 px).
import { contrastRatio } from '@prb/ui/testing';
import { expect, test } from '@playwright/test';
import { openDisplaySettings } from './helpers';

test.use({ viewport: { width: 1366, height: 768 } });

for (const theme of ['light', 'dark', 'contrast'] as const)
  test(`TC-R1-96-34 TC-R1-96-39 the frame of /sign-in in ${theme}`, async ({ page, context }) => {
    if (theme !== 'light')
      await context.addCookies([
        { name: 'prb_theme', value: theme, domain: '127.0.0.1', path: '/', sameSite: 'Lax' },
      ]);
    await page.goto('/sign-in');
    await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
    const read = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            ground: style.backgroundColor,
            image: style.backgroundImage,
            color: style.color,
            bottom: style.paddingBottom,
            line: `${style.borderBottomWidth} ${style.borderBottomStyle} ${style.borderBottomColor}`,
            height: element.getBoundingClientRect().height,
          };
        });
    const header = await read('header.rb-console-head');
    expect(header.image).toBe('none');
    expect(header.bottom).toBe('0px');
    if (theme === 'contrast') expect(header.line).toBe('1px solid rgb(255, 255, 255)');
    else {
      expect(header.ground).toBe(theme === 'light' ? 'rgb(29, 36, 48)' : 'rgb(15, 22, 32)');
      expect(contrastRatio(header.color, header.ground)).toBeGreaterThanOrEqual(4.5);
    }
    expect((await read('main input.rb-input')).height).toBe(36);
    expect((await read('main .rb-btn-primary')).height).toBe(36);
    await openDisplaySettings(page);
    expect((await read('header button[name="size"]')).height).toBe(32);
    await expect(page.locator('.rb-portal, .rb-wave, .rb-ctl, .rb-eye')).toHaveCount(0);
  });
