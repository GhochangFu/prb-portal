// Accessibility of the console screens (R1-24 Task 11): axe in each theme and width, the structure
// of the dashboard, the reflow at 320 px and the language of the pages.
import type { Page } from '@playwright/test';
import { totpCode, totpStepOf } from '@prb/staff';
import { findReflowProblems } from '@prb/ui/testing';
import { displayCookies, expectNoAxeViolations, THEMES, V1280, V320, type Theme } from '../helpers';
import { expect, test } from './fixtures';
import { signInInBrowser, stepOneInBrowser } from './pages';
import { T0 } from './ports';
import { control } from './control';
import { statRow } from './world';

const WIDTHS = [V1280, V320];
const QR_ALT = 'QR code for your authenticator app';

// Each theme and each width: the display cookie and the viewport, then visit() and axe.
async function axeInEachDisplay(page: Page, visit: () => Promise<void>): Promise<void> {
  for (const theme of THEMES) {
    for (const viewport of WIDTHS) {
      await test.step(`${theme} ${String(viewport.width)} px`, async () => {
        await page.context().addCookies(displayCookies({ theme }));
        await page.setViewportSize(viewport);
        await visit();
        await expectNoAxeViolations(page);
      });
    }
  }
}

// The attribute of the theme on html, as the root layout writes it for the cookie prb_theme
// (htmlDisplayAttributes of @prb/ui). For a view that a reload cannot show again (the set-up and
// the recovery codes are shown 1 time).
async function showTheme(page: Page, theme: Theme): Promise<void> {
  await page.evaluate((value) => {
    if (value === 'light') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', value);
  }, theme);
  // The buttons have a colour transition of 0.15 s: axe reads the colours at its end.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
}

async function axeInEachDisplayOfView(page: Page): Promise<void> {
  for (const theme of THEMES) {
    for (const viewport of WIDTHS) {
      await test.step(`${theme} ${String(viewport.width)} px`, async () => {
        await showTheme(page, theme);
        await page.setViewportSize(viewport);
        await expectNoAxeViolations(page);
      });
    }
  }
}

test('TC-R1-24-75 (sign-in) /sign-in, empty and with the error, has no axe violation', async ({
  page,
}) => {
  await axeInEachDisplay(page, async () => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
  });
  // The error of TC-R1-24-05 (b): an unknown e-mail address.
  await axeInEachDisplay(page, async () => {
    await page.goto('/sign-in');
    await page.getByLabel('E-mail address').fill('nobody@prb.example.test');
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill('wrong-password-123');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toBeFocused();
  });
});

test('TC-R1-24-75 (code) /sign-in/code has no axe violation', async ({ page, world }) => {
  await world.seed('PA1');
  await world.stepOne(page, 'PA1');
  await axeInEachDisplay(page, async () => {
    await page.goto('/sign-in/code');
    await expect(page.getByRole('textbox', { name: 'Code', exact: true })).toBeVisible();
  });
});

test('TC-R1-24-75 (first sign-in) the set-up, the recovery codes and /account/password have no axe violation', async ({
  page,
  world,
}) => {
  await world.seed('PA2');
  await stepOneInBrowser(page, world, 'PA2');
  await expect(page.getByRole('img', { name: QR_ALT })).toBeVisible();
  await axeInEachDisplayOfView(page);

  await page.setViewportSize(V1280);
  const secret = ((await page.locator('#totp-secret').textContent()) ?? '').replaceAll(/\s/g, '');
  await page
    .getByRole('textbox', { name: 'Code', exact: true })
    .fill(totpCode(secret, totpStepOf(await control.now())));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/sign-in\/recovery-codes$/);
  await expect(page.locator('#recovery-codes li')).toHaveCount(10);
  await axeInEachDisplayOfView(page);

  await page.setViewportSize(V1280);
  await showTheme(page, 'light');
  await page.getByRole('button', { name: 'I have saved the codes' }).click();
  await expect(page).toHaveURL(/\/account\/password$/);
  await axeInEachDisplay(page, async () => {
    await page.goto('/account/password');
    await expect(page.getByLabel('Current password')).toBeVisible();
  });
});

test('TC-R1-24-75 (dashboard) the figures, the empty state and the error state have no axe violation', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  await axeInEachDisplay(page, async () => {
    await page.goto('/dashboard?drive=kpsi26');
    await expect(page.locator('main dl')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
  });
  await axeInEachDisplay(page, async () => {
    await page.goto('/dashboard?drive=kpc26');
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('No figures yet');
  });
  // The error state of TC-R1-24-58.
  await world.revokeStatisticsRead();
  await axeInEachDisplay(page, async () => {
    await page.goto('/dashboard?drive=kpsi26');
    await expect(page.locator('main .rb-notice-danger')).toBeVisible();
  });
});

test('TC-R1-24-75 (403) the page of TC-R1-24-34 has no axe violation', async ({ page, world }) => {
  await world.seedST();
  await world.seed('PU1');
  await world.logIn(page, 'PU1');
  await axeInEachDisplay(page, async () => {
    const answer = await page.goto('/dashboard?drive=kpsi26');
    expect(answer?.status()).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'You do not have access to this page',
    );
  });
});

test('TC-R1-24-78 the dashboard has 1 h1, ordered headings, the landmarks and labelled tables', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  await page.goto('/dashboard?drive=kpsi26');
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();

  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveText('Dashboard');
  const levels = await page
    .locator('h1, h2, h3, h4, h5, h6')
    .evaluateAll((headings) => headings.map((h) => Number(h.tagName.slice(1))));
  expect(levels[0]).toBe(1);
  for (let i = 1; i < levels.length; i += 1) {
    expect(levels[i] ?? 0, `heading ${String(i)}: ${levels.join(',')}`).toBeLessThanOrEqual(
      (levels[i - 1] ?? 0) + 1,
    );
  }
  await expect(page.locator('header')).toHaveCount(1);
  await expect(page.locator('nav')).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Console', exact: true })).toHaveCount(1);
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('footer')).toHaveCount(1);

  const tables = await page.locator('main table').evaluateAll((list) =>
    list.map((table) => ({
      caption: (table.querySelector('caption')?.textContent ?? '').trim(),
      scopes: Array.from(table.querySelectorAll('thead th'), (th) => th.getAttribute('scope')),
    })),
  );
  expect(tables).toHaveLength(6);
  for (const table of tables) {
    expect(table.caption).not.toBe('');
    expect(table.scopes.length).toBeGreaterThan(0);
    for (const scope of table.scopes) expect(scope, table.caption).toBe('col');
  }
  const select = page.getByRole('combobox', { name: 'Drive', exact: true });
  await expect(select).toHaveCount(1);
  // A visible label (its text has the mark of a required field).
  const id = await select.getAttribute('id');
  await expect(page.locator(`label[for="${id ?? ''}"]`)).toHaveText(/^Drive\b/);
  await expect(page.locator('main dl')).toHaveCount(1);
  await expect(page.locator('main dl dt').first()).toHaveText('Applications');
  await expect(page).toHaveTitle('Dashboard – WBPRB Admin Console');
  await expect(page.locator('main [aria-live="polite"]')).toHaveCount(1);
});

test('TC-R1-24-79 at 320 px and text size 120 % nothing is cut off', async ({ page, world }) => {
  await world.seedST();
  await world.seed('PA1');
  await world.seed('PA2');
  await page.context().addCookies(displayCookies({ size: '120' }));
  await page.setViewportSize(V320);
  const problems = async (): Promise<string[]> => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    return page.evaluate(findReflowProblems, 320);
  };

  await page.goto('/sign-in');
  await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
  expect(await problems()).toEqual([]);

  await stepOneInBrowser(page, world, 'PA2');
  await expect(page.getByRole('img', { name: QR_ALT })).toBeVisible();
  expect(await problems()).toEqual([]);

  await world.logIn(page, 'PA1');
  await page.goto('/dashboard?drive=kpsi26');
  await expect(page.locator('main table')).toHaveCount(6);
  expect(await problems()).toEqual([]);
});

const DISTRICT = 'দার্জিলিং'.normalize('NFC');
const POST = 'কনস্টেবল'.normalize('NFC');

// The lang of the nearest element with a lang attribute around the element whose own text is the
// text (the innermost element with this text).
function langsOf(page: Page, scope: string, text: string): Promise<(string | null)[]> {
  return page.locator(scope).evaluateAll((roots, value) => {
    const found = roots
      .flatMap((root) => Array.from(root.querySelectorAll('*')))
      .filter(
        (element) =>
          element.textContent.trim() === value &&
          !Array.from(element.children).some((child) => child.textContent.trim() === value),
      );
    return found.map((element) => element.closest('[lang]')?.getAttribute('lang') ?? null);
  }, text);
}

test('TC-R1-24-80 the page is English; the Bengali name and values have lang="bn"', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.setStatistics(
    'kpsi26',
    [statRow('application', 'submitted', 'GEN', 'M', DISTRICT, POST, 4)],
    { calculatedAt: new Date(T0).toISOString(), applications: 169, groups: 5 },
  );
  const sb = await world.seed('SB');
  await signInInBrowser(page, world, 'SB');
  await page.goto('/dashboard?drive=kpsi26');
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();

  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(sb.name).toBe('সৌরভ পাল');
  const headerLangs = await langsOf(page, 'header', sb.name);
  expect(headerLangs.length).toBeGreaterThan(0);
  for (const lang of headerLangs) expect(lang).toBe('bn');
  const shown = await page
    .locator('header [lang="bn"]')
    .evaluateAll((list) => list.map((element) => element.textContent.trim()));
  // The same code points as the stored name (an exact string match).
  expect(shown).toContain(sb.name);
  expect(await langsOf(page, 'main table', DISTRICT)).toEqual(['bn']);
  expect(await langsOf(page, 'main table', POST)).toEqual(['bn']);

  for (const name of ['বাংলা', 'English']) {
    await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  expect(await page.locator('body').innerText()).not.toMatch(/[ऀ-ॿ]/);
  expect(await page.content()).not.toMatch(/[ऀ-ॿ]/);
  await expectNoAxeViolations(page);
});
