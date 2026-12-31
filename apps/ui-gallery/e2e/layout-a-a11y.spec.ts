// R1-58: accessibility of the layout-A fixtures in a real Chromium (revamp §2 anti-goals, ux §10):
// axe in the 3 themes (TC-R1-58-43), no content lost at 320 px with 120 % text (TC-R1-58-44 (a))
// and the focus ring of decision 8 on each control of layout-a (TC-R1-58-47 (b)).
import { fixtures } from '@prb/ui/fixtures';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import { expect, type Page, test } from '@playwright/test';
import { bgOf, focusedOutline, open, runAxe, THEMES, V1280, V320, V390 } from './helpers.js';

test.describe.configure({ mode: 'parallel' });

interface Variant {
  fixture: string;
  params: Record<string, string>;
}

/** The new fixtures of R1-58 and the portal frame, in their states. */
const VARIANTS: readonly Variant[] = [
  { fixture: 'application-strip', params: {} },
  { fixture: 'horizontal-stepper', params: { current: '1' } },
  { fixture: 'horizontal-stepper', params: { current: '2' } },
  { fixture: 'horizontal-stepper', params: { current: '5' } },
  { fixture: 'field-grid', params: {} },
  { fixture: 'side-column', params: {} },
  { fixture: 'step-card', params: {} },
  { fixture: 'group-heading', params: {} },
  { fixture: 'read-only-field', params: {} },
  { fixture: 'layout-a', params: {} },
  { fixture: 'portal-shell', params: { signedIn: '1' } },
  { fixture: 'portal-shell', params: {} },
  { fixture: 'portal-header', params: { flow: '1' } },
];

function label({ fixture, params }: Variant): string {
  const query = new URLSearchParams(params).toString();
  return query === '' ? fixture : `${fixture}?${query}`;
}

function describeViolations(
  where: string,
  violations: Awaited<ReturnType<typeof runAxe>>['violations'],
): string[] {
  return violations.map(
    (violation) =>
      `${where}: ${violation.id} (${violation.nodes.map((node) => node.target.join(' ')).join(', ')})`,
  );
}

/**
 * Opens the menu (or the display toggle of a flow page) and the "All steps" list where the page
 * shows them: each visible closed toggle in English and Bengali.
 */
async function openPanels(page: Page): Promise<number> {
  const toggles = page.locator('button[aria-expanded="false"][aria-controls]');
  const ids = await toggles.evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute('aria-controls') ?? ''),
  );
  let opened = 0;
  for (const id of ids) {
    const button = page.locator(`button[aria-controls="${id}"]`);
    if (!(await button.isVisible())) continue;
    // A click before hydration does nothing: click again until the toggle is open.
    await expect(async () => {
      if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
    }).toPass();
    opened += 1;
  }
  return opened;
}

test('TC-R1-58-43 the gallery has 52 fixtures (R1-60 adds the 4 samples, R1-96 the buttons, R1-161 a list)', () => {
  expect(Object.keys(fixtures)).toHaveLength(52);
});

for (const variant of VARIANTS) {
  test(`TC-R1-58-43 axe finds no violation in ${label(variant)} in the 3 themes`, async ({
    page,
  }) => {
    const violations: string[] = [];
    for (const lang of ['en', 'bn'] as const) {
      for (const theme of THEMES) {
        for (const viewport of [V1280, V320]) {
          await page.setViewportSize(viewport);
          await open(page, variant.fixture, { lang, theme, params: variant.params });
          const where = `${label(variant)} ${lang} ${theme} ${String(viewport.width)}`;
          await expect(page.locator('h1'), where).toHaveCount(1);
          violations.push(...describeViolations(where, (await runAxe(page)).violations));
        }
      }
    }
    expect(violations).toEqual([]);
  });
}

const OPEN_AT_390: readonly Variant[] = [
  { fixture: 'horizontal-stepper', params: { current: '2' } },
  { fixture: 'portal-shell', params: { signedIn: '1' } },
  { fixture: 'portal-shell', params: {} },
  { fixture: 'layout-a', params: {} },
];

for (const variant of OPEN_AT_390) {
  test(`TC-R1-58-43 axe finds no violation in ${label(variant)} at 390 px with the menu and the list open`, async ({
    page,
  }) => {
    const violations: string[] = [];
    for (const lang of ['en', 'bn'] as const) {
      for (const theme of THEMES) {
        await page.setViewportSize(V390);
        await open(page, variant.fixture, { lang, theme, params: variant.params });
        const where = `${label(variant)} ${lang} ${theme} 390 open`;
        // These pages have a toggle: wait until it shows, as a read right after open() can come first.
        await expect(
          page
            .locator('button[aria-expanded="false"][aria-controls]')
            .locator('visible=true')
            .first(),
          where,
        ).toBeVisible();
        expect(await openPanels(page), where).toBeGreaterThan(0);
        violations.push(...describeViolations(where, (await runAxe(page)).violations));
      }
    }
    expect(violations).toEqual([]);
  });
}

for (const variant of VARIANTS) {
  test(`TC-R1-58-44 (a) no content is lost at 320 px with 120 % text in ${label(variant)}`, async ({
    page,
  }) => {
    for (const lang of ['en', 'bn'] as const) {
      await page.setViewportSize(V320);
      await open(page, variant.fixture, { lang, size: '120', params: variant.params });
      await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
      const where = `${label(variant)} ${lang}`;
      expect(await page.evaluate(findReflowProblems, 320), where).toEqual([]);
      await openPanels(page);
      expect(await page.evaluate(findReflowProblems, 320), `${where} open`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), where).toBe(320);
    }
  });
}

/** The ring colours of TC-R1-38-78: in the page, and on the navy and orange grounds (R1-96). */
const RING = {
  light: { page: 'rgb(29, 79, 215)', inverse: 'rgb(255, 255, 255)' },
  dark: { page: 'rgb(157, 188, 255)', inverse: 'rgb(255, 255, 255)' },
  contrast: { page: 'rgb(0, 229, 255)', inverse: 'rgb(0, 229, 255)' },
} as const;

for (const theme of THEMES) {
  test(`TC-R1-58-47 (b) each focused control of layout-a has the focus ring in ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize(V1280);
    await open(page, 'layout-a', { theme });
    const seen: string[] = [];
    for (let i = 0; i < 120; i += 1) {
      await page.keyboard.press('Tab');
      const ring = await focusedOutline(page);
      // Some names repeat (the breadcrumb and the nav both have "Dashboard"): stop at the first
      // control again, when the focus has gone round the page.
      if (ring === null || ring.name === seen[0]) break;
      seen.push(ring.name);
      // R1-96: the header is navy and orange too. The current page is a tab with the page colour.
      const { inverse, inNav } = await page.evaluate(() => {
        const element = document.activeElement;
        return {
          inverse:
            element?.closest('.rb-footer, .rb-banner') != null &&
            element.getAttribute('aria-current') !== 'page',
          inNav: element?.closest('.rb-bar-nav') != null,
        };
      });
      expect(ring.outlineStyle, ring.name).toBe('solid');
      expect(ring.outlineWidth, ring.name).toBe('3px');
      // R1-96: the ring of a menu link is inside the link, on the ground of the link.
      const inside = inNav && theme !== 'contrast';
      expect(ring.outlineOffset, ring.name).toBe(ring.isField ? '0px' : inside ? '-3px' : '2px');
      expect(ring.outlineColor, ring.name).toBe(inverse ? RING[theme].inverse : RING[theme].page);
      const ground = inside ? await bgOf(page.locator(':focus')) : ring.ground;
      expect(contrastRatio(ring.outlineColor, ground), ring.name).toBeGreaterThanOrEqual(3);
    }
    expect(seen.length, seen.join('\n')).toBeGreaterThan(25);
  });
}
