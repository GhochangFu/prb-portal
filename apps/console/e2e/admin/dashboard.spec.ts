// The dashboard screen of the console (R1-24 Task 10): the figures, the select "Drive", the
// empty state, an unknown drive and the page with no JavaScript.
import { calculatedText } from '../../lib/dashboard-view';
import { expectNoAxeViolations } from '../helpers';
import { EXTRA_KPSI26, figureOf, figuresOf, hasFigure, tablesOf } from './dashboard-pages';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, T0, UA } from './ports';

const NO_REDIRECT = { maxRedirects: 0 };

test('TC-R1-24-53 the dashboard shows the figures, the 6 tables and the time of kpsi26', async ({
  page,
  world,
}) => {
  await world.seedST();
  const calculatedAt = new Date(Date.now() - 30_000).toISOString();
  await world.setStatistics('kpsi26', [], { calculatedAt, applications: 165, groups: 4 });
  await world.seed('PA1');
  await world.logIn(page, 'PA1');

  await page.goto('/dashboard?drive=kpsi26');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  await expect(page).toHaveTitle('Dashboard – WBPRB Admin Console');
  expect(await figuresOf(page)).toEqual([
    ['Applications', '165'],
    ['Submitted', '155'],
    ['Draft', '10'],
  ]);
  expect(await tablesOf(page)).toEqual([
    { caption: 'Applications by stage', rows: [['application', '165']] },
    {
      caption: 'Applications by state',
      rows: [
        ['Submitted', '155'],
        ['Draft', '10'],
      ],
    },
    {
      caption: 'Applications by category',
      rows: [
        ['GEN', '127'],
        ['SC', '35'],
        ['Not given', '3'],
      ],
    },
    {
      caption: 'Applications by gender',
      rows: [
        ['M', '120'],
        ['F', '42'],
        ['Not given', '3'],
      ],
    },
    {
      caption: 'Applications by district',
      rows: [
        ['DJL', '120'],
        ['KOL', '42'],
        ['Other state', '3'],
      ],
    },
    {
      caption: 'Applications by post',
      rows: [
        ['SI', '162'],
        ['Not given', '3'],
      ],
    },
  ]);
  await expect(page.locator('main')).toContainText(calculatedText(calculatedAt));
  await expect(page.locator('main .rb-notice-warning')).toHaveCount(0);
});

test('TC-R1-24-54 the select "Drive" has the ready drives of the scope and changes the drive', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  await page.goto('/dashboard?drive=kpsi26');

  const select = page.getByRole('combobox', { name: 'Drive', exact: true });
  await expect(select.locator('option')).toHaveText(['kpc26', 'kpsi26', 'wbpc26']);
  await expect(select).toHaveValue('kpsi26');
  // The control "Refresh" is a button after the hydration.
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();

  await select.focus();
  await select.selectOption('wbpc26');
  await page.waitForURL(`${E2E_ORIGIN}/dashboard?drive=wbpc26`);
  await expect.poll(() => figureOf(page, 'Applications')).toBe('12,34,567');
  await expect(page.getByRole('heading', { level: 2, name: 'Drive wbpc26' })).toBeVisible();
  await expect(select).toBeFocused();
  await expect(select).toHaveValue('wbpc26');
});

test('TC-R1-24-55 a drive with no run shows the empty state', async ({ page, world }) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn(page, 'PA1');

  await page.goto('/dashboard');
  await expect(page.getByRole('combobox', { name: 'Drive', exact: true })).toHaveValue('kpc26');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Drive kpc26');
  await expect(page.getByRole('heading', { level: 3 })).toHaveText('No figures yet');
  await expect(page.locator('main')).toContainText(
    'The figures show here after the first calculation. The calculation runs each minute.',
  );
  await expect(page.locator('main dl')).toHaveCount(0);
  await expect(page.locator('main table')).toHaveCount(0);
  const text = await page.locator('main').innerText();
  expect(text).not.toMatch(/\b0\b/);
  expect(text).not.toContain('Calculated at');
  await expectNoAxeViolations(page);
});

test('TC-R1-24-61 an unknown, a not-ready or a script drive gives 404 "Drive not found"', async ({
  request,
  page,
  world,
  control,
}) => {
  await world.seedST();
  // 2 sign-ins: each in its own TOTP step (R1-07 refuses a code that was used).
  await control.clock(T0);
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');
  const drives = ['zz99', 'wbps26', '%3Cscript%3Ealert(1)%3C%2Fscript%3E'];
  for (const drive of drives) {
    const res = await request.get(`/dashboard?drive=${drive}`, NO_REDIRECT);
    expect(res.status(), drive).toBe(404);
    // Next.js 16.4 renders a notFound() of a page in the browser (the error shell of the
    // server answer has the not-found tree in its Flight data).
    const body = await res.text();
    expect(body, drive).toContain('Drive not found');
    expect(body, drive).not.toContain('<script>alert(1)</script>');
    // No figure of kpsi26 (165 applications). The body has a random request ID.
    expect(hasFigure(body, '165'), drive).toBe(false);
  }
  // An array value is not a drive.
  const twice = await request.get('/dashboard?drive=kpsi26&drive=wbpc26', NO_REDIRECT);
  expect(twice.status()).toBe(404);

  await control.clock(T0 + 30_000);
  await world.logIn(page, 'PA1');
  for (const drive of drives) {
    const answer = await page.goto(`/dashboard?drive=${drive}`);
    expect(answer?.status(), drive).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Drive not found');
    await expect(page.getByRole('link', { name: 'Go to the dashboard' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    expect(await page.locator('script', { hasText: 'alert(1)' }).count(), drive).toBe(0);
    await expect(page.locator('main')).not.toContainText('alert(1)');
  }
});

test('TC-R1-24-63 the dashboard works with no JavaScript', async ({ browser, world }) => {
  await world.seedST();
  await world.seed('PA1');
  const context = await browser.newContext({
    javaScriptEnabled: false,
    baseURL: E2E_ORIGIN,
    userAgent: UA,
  });
  try {
    await world.logIn(context, 'PA1');
    const page = await context.newPage();
    await page.goto('/dashboard?drive=kpsi26');
    expect(await figureOf(page, 'Applications')).toBe('165');

    await world.setStatistics('kpsi26', EXTRA_KPSI26, {
      calculatedAt: new Date().toISOString(),
      applications: 170,
      groups: 5,
    });
    const refresh = page.getByRole('link', { name: 'Refresh' });
    await expect(refresh).toHaveAttribute('href', '/dashboard?drive=kpsi26');
    await refresh.click();
    await page.waitForLoadState();
    expect(await figureOf(page, 'Applications')).toBe('170');

    const form = page.locator('main form');
    await expect(form).toHaveAttribute('method', 'get');
    await expect(form).toHaveAttribute('action', '/dashboard');
    await page.getByRole('combobox', { name: 'Drive', exact: true }).selectOption('wbpc26');
    await page.getByRole('button', { name: 'Show' }).click();
    await page.waitForURL(`${E2E_ORIGIN}/dashboard?drive=wbpc26`);
    expect(await figureOf(page, 'Applications')).toBe('12,34,567');
  } finally {
    await context.close();
  }
});
