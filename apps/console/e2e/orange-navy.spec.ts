// R1-96 (TC-R1-96-34, TC-R1-96-39): the signed-out console has the navy bars and no wave band; its
// layout and its control sizes do not change.
import { contrastRatio } from '@prb/ui/testing';
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1366, height: 768 } });

for (const theme of ['light', 'dark', 'contrast'] as const)
  test(`TC-R1-96-34 TC-R1-96-39 the frame of /sign-in in ${theme}`, async ({ page, context }) => {
    if (theme !== 'light')
      await context.addCookies([
        { name: 'prb_theme', value: theme, domain: '127.0.0.1', path: '/', sameSite: 'Lax' },
      ]);
    await page.goto('/sign-in');
    await page.locator('.rb-utility .rb-display[data-open]').waitFor({ state: 'attached' });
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
    const header = await read('header .rb-header, header.rb-header');
    expect(header.image).toBe('none');
    expect(header.bottom).toBe('0px');
    if (theme === 'contrast') expect(header.line).toBe('1px solid rgb(255, 255, 255)');
    else {
      const utility = await read('.rb-utility');
      const navy = theme === 'light' ? 'rgb(19, 32, 59)' : 'rgb(11, 20, 38)';
      expect(utility.ground).toBe(navy);
      expect(contrastRatio(utility.color, utility.ground)).toBeGreaterThanOrEqual(4.5);
    }
    expect((await read('main input.rb-input')).height).toBe(48);
    expect((await read('main .rb-btn-primary')).height).toBe(48);
    expect((await read('.rb-utility button[name="size"]')).height).toBe(32);
    await expect(page.locator('.rb-portal, .rb-wave, .rb-ctl, .rb-eye')).toHaveCount(0);
  });
