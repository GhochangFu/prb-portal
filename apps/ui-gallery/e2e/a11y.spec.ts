// Accessibility and CSP of each fixture of the gallery in a real Chromium (Task 9 of R1-38): axe
// (TC-R1-38-74), the 320 px reflow (TC-R1-38-76), the focus ring (TC-R1-38-78), no inline style
// and no CSP error (TC-R1-38-83), no third-party request (TC-R1-38-84).
import { fixtures } from '@prb/ui/fixtures';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import { expect, test } from '@playwright/test';
import {
  focusedOutline,
  open,
  type OpenOptions,
  runAxe,
  styledElements,
  THEMES,
  V1280,
  V320,
  V390,
  watchCsp,
  fixturePath,
} from './helpers.js';

test.describe.configure({ mode: 'parallel' });

/** The fixtures that the gallery also shows in Bengali: the shell, the frame, the form, layout A and the samples. */
const BENGALI = new Set([
  'utility-bar',
  'portal-header',
  'portal-footer',
  'menu-button',
  'portal-shell',
  'links',
  'form-step-frame',
  'text-field',
  'field-types',
  'select-field',
  'choice-group',
  'date-of-birth',
  'otp-input',
  'file-upload',
  'form-section',
  'error-summary',
  'form-fields',
  // R1-58: the layout-A fixtures.
  'application-strip',
  'horizontal-stepper',
  'field-grid',
  'step-card',
  'group-heading',
  'read-only-field',
  'side-column',
  'layout-a',
  // R1-60: the 4 samples of the rules window.
  'sample-photo-correct',
  'sample-photo-mistakes',
  'sample-signature-correct',
  'sample-signature-wrong',
]);

/** Each fixture in its states. The frame is on step 1, 2 and 5, and locked on step 5. */
const VARIANTS: readonly { fixture: string; params: Record<string, string> }[] = [
  ...Object.keys(fixtures)
    .filter((name) => name !== 'form-step-frame')
    .sort()
    .map((fixture) => ({ fixture, params: {} })),
  { fixture: 'form-step-frame', params: { current: '1' } },
  { fixture: 'form-step-frame', params: { current: '2' } },
  { fixture: 'form-step-frame', params: { current: '5' } },
  { fixture: 'form-step-frame', params: { current: '5', locked: '1' } },
  { fixture: 'portal-header', params: { signedIn: '1' } },
  { fixture: 'portal-header', params: { flow: '1' } },
  { fixture: 'portal-shell', params: { signedIn: '1' } },
  { fixture: 'portal-footer', params: { helpline: 'long' } },
  { fixture: 'otp-input', params: { error: '1' } },
  { fixture: 'console-shell', params: { signedOut: '1' } },
  { fixture: 'horizontal-stepper', params: { current: '1' } },
  { fixture: 'horizontal-stepper', params: { current: '5' } },
];

function label(fixture: string, params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString();
  return query === '' ? fixture : `${fixture}?${query}`;
}

test('TC-R1-38-74 the gallery has a page for each of the 51 fixtures', () => {
  expect(Object.keys(fixtures)).toHaveLength(51);
});

for (const { fixture, params } of VARIANTS) {
  test(`TC-R1-38-74 axe finds no violation in ${label(fixture, params)}`, async ({ page }) => {
    const langs = BENGALI.has(fixture) ? (['en', 'bn'] as const) : (['en'] as const);
    const violations: string[] = [];
    for (const lang of langs) {
      for (const theme of THEMES) {
        for (const viewport of [V1280, V320]) {
          await page.setViewportSize(viewport);
          await open(page, fixture, { lang, theme, params });
          // One h1 on each page: the gallery adds its h1 only when the fixture has none.
          await expect(page.locator('h1'), `${label(fixture, params)} ${lang}`).toHaveCount(1);
          const result = await runAxe(page);
          for (const violation of result.violations) {
            const targets = violation.nodes.map((node) => node.target.join(' ')).join(', ');
            violations.push(
              `${label(fixture, params)} lang=${lang} theme=${theme} width=${String(viewport.width)}: ${violation.id} (${targets})`,
            );
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });
}

const REFLOW: readonly { fixture: string; params: Record<string, string>; menu: boolean }[] = [
  { fixture: 'portal-shell', params: { signedIn: '1' }, menu: true },
  { fixture: 'form-step-frame', params: { current: '2' }, menu: false },
  { fixture: 'form-step-frame', params: { current: '5', locked: '1' }, menu: false },
  { fixture: 'data-table-stack', params: {}, menu: false },
  { fixture: 'acknowledgement-slip', params: {}, menu: false },
  { fixture: 'console-shell', params: {}, menu: true },
  { fixture: 'otp-input', params: {}, menu: false },
  { fixture: 'portal-footer', params: { helpline: 'long' }, menu: false },
];

for (const { fixture, params, menu } of REFLOW) {
  test(`TC-R1-38-76 (gallery) no content is lost at 320 px with 120 % text in ${label(fixture, params)}`, async ({
    page,
  }) => {
    await page.setViewportSize(V320);
    await open(page, fixture, { size: '120', params });
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    if (menu) {
      const button = page.getByRole('button', { name: 'Menu' });
      await button.click();
      // The page behind the drawer of the console is inert, so its button has no role (R1-161).
      if (fixture === 'console-shell') {
        expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
        await page.getByRole('button', { name: 'Close the menu' }).click();
      } else await expect(button).toHaveAttribute('aria-expanded', 'true');
    }
    expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
  });
}

/** The ring colours of TC-R1-38-78: in the page, and in the utility bar and the footer. */
const RING = {
  light: { page: 'rgb(29, 79, 215)', inverse: 'rgb(255, 255, 255)' },
  dark: { page: 'rgb(157, 188, 255)', inverse: 'rgb(255, 255, 255)' },
  contrast: { page: 'rgb(0, 229, 255)', inverse: 'rgb(0, 229, 255)' },
} as const;

for (const theme of THEMES) {
  test(`TC-R1-38-78 (gallery) each focused control of form-fields has the focus ring in ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize(V1280);
    await open(page, 'form-fields', { theme });
    const seen: string[] = [];
    for (let i = 0; i < 80; i += 1) {
      await page.keyboard.press('Tab');
      const ring = await focusedOutline(page);
      if (ring === null || seen.includes(ring.name)) break;
      seen.push(ring.name);
      expect(ring.outlineStyle, ring.name).toBe('solid');
      expect(ring.outlineWidth, ring.name).toBe('3px');
      expect(ring.outlineOffset, ring.name).toBe(ring.isField ? '0px' : '2px');
      expect(ring.outlineColor, ring.name).toBe(
        ring.inUtilityOrFooter ? RING[theme].inverse : RING[theme].page,
      );
      expect(contrastRatio(ring.outlineColor, ring.ground), ring.name).toBeGreaterThanOrEqual(3);
    }
    expect(seen.length).toBeGreaterThan(5);
  });
}

for (const name of Object.keys(fixtures).sort()) {
  test(`TC-R1-38-83 (gallery) ${name} has no inline style and no CSP error`, async ({ page }) => {
    const csp = watchCsp(page);
    await page.setViewportSize(V1280);
    await open(page, name);
    await page.waitForLoadState('networkidle');
    expect(await styledElements(page)).toEqual([]);
    expect(csp).toEqual([]);
  });
}

for (const viewport of [V1280, V390]) {
  test(`TC-R1-38-84 (gallery) form-step-frame loads only from the gallery at ${String(viewport.width)} px`, async ({
    page,
    baseURL,
  }) => {
    const requests: string[] = [];
    const fonts: { url: string; status: number }[] = [];
    page.on('request', (request) => requests.push(request.url()));
    page.on('response', (response) => {
      if (response.request().resourceType() === 'font') {
        fonts.push({ url: response.url(), status: response.status() });
      }
    });
    await page.setViewportSize(viewport);
    const options: OpenOptions = { params: { current: '2' } };
    await page.goto(fixturePath('form-step-frame', options));
    await page.waitForLoadState('networkidle');
    expect(requests.length).toBeGreaterThan(1);
    expect(requests.filter((url) => new URL(url).origin !== baseURL)).toEqual([]);
    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) expect(font.status, font.url).toBe(200);
  });
}
