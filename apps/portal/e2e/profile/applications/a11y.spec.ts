// Accessibility of the page "My applications" (R1-23): axe (WCAG 2.1 AA) in the 3 themes at 1280 px
// and 390 px, the empty state, and the keyboard order of the actions.
import type { Page } from '@playwright/test';
import { THEMES, V1280, V390, axeViolations, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { P3 } from '../drives/drives-world';
import { NOW, P1, PAGE, expect, test, withRows } from './applications-world';

const SI_APPLY = `${ORIGIN}/drives/wbp_si_2024/apply`;

/** Waits until no CSS transition or animation of the page runs (axe reads the colours). */
async function settled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

/** The focused element: `a:<text>`, `button:<text>` or `<tag>:<id>`. */
function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null) return 'none';
    const tag = element.tagName.toLowerCase();
    if (tag === 'a') return `a:${element.textContent.trim()}`;
    if (tag === 'button') return `button:${element.textContent.trim()}`;
    return `${tag}:${element.id}`;
  });
}

function outlineWidth(page: Page): Promise<number> {
  return page.evaluate(() => {
    const element = document.activeElement;
    return element === null ? 0 : Number.parseFloat(getComputedStyle(element).outlineWidth);
  });
}

// The focus on the h2 of the first card (no stop of the Tab order itself).
async function focusFirstHeading(page: Page): Promise<void> {
  await page
    .locator('main article h2')
    .first()
    .evaluate((h) => {
      (h as HTMLElement).tabIndex = -1;
      (h as HTMLElement).focus();
    });
}

test.describe('accessibility of the page My applications', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(NOW);
  });

  test('TC-R1-23-33 axe in Standard, Dark and High contrast', async ({
    page,
    context,
    drives,
    apps,
  }) => {
    test.setTimeout(90_000);
    await withRows(page, drives, apps, P1);
    for (const theme of THEMES) {
      await setDisplayCookies(context, { theme }, ORIGIN);
      for (const viewport of [V1280, V390]) {
        const label = `${theme} ${String(viewport.width)}`;
        await page.setViewportSize(viewport);
        await page.goto(PAGE);
        await expect(page.locator('main article')).toHaveCount(3);
        const html = page.locator('html');
        if (theme === 'light') await expect(html).not.toHaveAttribute('data-theme');
        else await expect(html).toHaveAttribute('data-theme', theme);
        await settled(page);
        expect.soft(await axeViolations(page), label).toStrictEqual([]);
        await expect(page.locator('h1')).toHaveCount(1);
        const pay = page
          .getByRole('main')
          .getByRole('button', { name: 'Pay the fee', exact: true });
        await expect(pay).toHaveAccessibleDescription('Payment is not open yet.');
        await expect(page.getByText('Payment is not open yet.', { exact: true })).toBeVisible();
      }
    }

    // R1-23 P8: the empty state of a second account, light, 1280 px.
    await setDisplayCookies(context, { theme: 'light' }, ORIGIN);
    await page.setViewportSize(V1280);
    await drives.cand(page, P3);
    await page.goto(PAGE);
    await expect(page.getByText('You have no applications yet.', { exact: true })).toBeVisible();
    await settled(page);
    expect.soft(await axeViolations(page), 'R1-23 P8 empty state light 1280').toStrictEqual([]);
  });

  test('TC-R1-23-34 keyboard', async ({ page, drives, apps }) => {
    await page.setViewportSize(V1280);
    await withRows(page, drives, apps, P1);
    await page.goto(PAGE);
    await expect(page.locator('main article')).toHaveCount(3);

    // From the top of the page, Tab gives the skip link first.
    await page.locator('body').evaluate((body) => {
      (body as HTMLElement).focus();
    });
    await page.keyboard.press('Tab');
    await expect(page.locator('a.rb-skip')).toBeFocused();

    // The actions in the card order, each with a visible focus ring.
    await focusFirstHeading(page);
    const stops: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      await page.keyboard.press('Tab');
      stops.push(await focused(page));
      expect(await outlineWidth(page), stops.at(-1)).toBeCloseTo(3, 0);
    }
    expect(stops[0]).toMatch(/^a:Continue the application/);
    expect(stops[1]).toBe('button:Pay the fee');
    // R1-17 (TC-R1-17-64): the action of a complete application downloads the application PDF.
    expect(stops[2]).toMatch(/^a:Download the application/);

    // Enter on Pay the fee changes nothing.
    await page.keyboard.press('Shift+Tab');
    const pay = page.getByRole('main').getByRole('button', { name: 'Pay the fee', exact: true });
    await expect(pay).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(ORIGIN + PAGE);
    await expect(pay).toBeFocused();

    // Enter on Continue the application opens the application page (again until hydrated).
    await expect(async () => {
      if (page.url() !== SI_APPLY) {
        await focusFirstHeading(page);
        await page.keyboard.press('Tab');
        expect(await focused(page)).toMatch(/^a:Continue the application/);
        await page.keyboard.press('Enter');
      }
      await expect(page).toHaveURL(SI_APPLY, { timeout: 1000 });
    }).toPass();
  });
});
