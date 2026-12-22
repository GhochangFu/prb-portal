import { type APIResponse, expect, test } from '@playwright/test';
import { BASE_URL, clickAndLoad, V1200, V1280, V390 } from './helpers';

test.use({ viewport: V1280 });

function setCookies(res: APIResponse): string[] {
  return res
    .headersArray()
    .filter((h) => h.name.toLowerCase() === 'set-cookie')
    .map((h) => h.value);
}

test('TC-R1-38-27 changes the text size with a session cookie, on each page, with no inline style', async ({
  page,
  context,
  browser,
}) => {
  await page.setViewportSize(V1200);
  await page.goto('/');
  const html = page.locator('html');

  // (1)
  await clickAndLoad(page, page.getByRole('button', { name: 'A+ Larger text', exact: true }));
  await expect(html).toHaveAttribute('data-text-size', '120');
  await expect(html).toHaveCSS('font-size', '19.2px');
  // R1-96: with A+ at 1200 px the header is in menu mode (the full bar needs 1229 px), so the
  // button is in the closed menu panel.
  await expect(page.locator('button[name="size"][value="120"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(html).not.toHaveAttribute('style');
  const cookie = (await context.cookies()).find((c) => c.name === 'prb_text_size');
  expect(cookie).toMatchObject({ value: '120', path: '/', sameSite: 'Lax', expires: -1 });

  // (2)
  await page.goto('/bn');
  await expect(html).toHaveAttribute('data-text-size', '120');
  await expect(html).toHaveCSS('font-size', '19.2px');

  // (3) R1-58: open the menu of the A+ page first.
  await page.locator('.rb-menu-btn').click();
  await clickAndLoad(page, page.getByRole('button', { name: 'A- লেখা ছোট করুন', exact: true }));
  await expect(html).toHaveAttribute('data-text-size', '90');
  await expect(html).toHaveCSS('font-size', '14.4px');
  await expect(page).toHaveURL(`${BASE_URL}/bn`);

  // (4)
  await clickAndLoad(page, page.getByRole('button', { name: 'A স্বাভাবিক আকার', exact: true }));
  await expect(html).toHaveCSS('font-size', '16px');
  const size = await html.getAttribute('data-text-size');
  expect(size === null || size === '100').toBe(true);

  // (5) A new browser context has no cookie: the default size.
  const fresh = await browser.newContext({ viewport: V1280 });
  const freshPage = await fresh.newPage();
  await freshPage.goto(`${BASE_URL}/`);
  await expect(freshPage.locator('html')).toHaveCSS('font-size', '16px');
  await expect(
    freshPage.getByRole('button', { name: 'A Normal text size', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await fresh.close();
});

test('TC-R1-38-28 has 3 colour themes as buttons, with the white logo plate in each', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const html = page.locator('html');
  const body = page.locator('body');
  const plate = page.locator('.rb-logo-plate');
  const themeGroup = page.getByRole('group', { name: 'Colour theme', exact: true });
  const canvas = (): Promise<string> =>
    html.evaluate((e) => getComputedStyle(e).getPropertyValue('--canvas').trim());
  const focusRing = (): Promise<string> =>
    html.evaluate((e) => getComputedStyle(e).getPropertyValue('--focus-ring').trim());
  const pressed = async (): Promise<string[]> => {
    const buttons = themeGroup.getByRole('button');
    const names: string[] = [];
    for (const button of await buttons.all()) {
      if ((await button.getAttribute('aria-pressed')) === 'true') {
        names.push((await button.textContent()) ?? '');
      }
    }
    return names;
  };

  await clickAndLoad(page, page.getByRole('button', { name: 'Dark', exact: true }));
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(await canvas()).toBe('#0f192c');
  await expect(body).toHaveCSS('background-color', 'rgb(15, 25, 44)');
  expect(await pressed()).toEqual(['Dark']);
  await expect(plate).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');

  await clickAndLoad(page, page.getByRole('button', { name: 'High contrast', exact: true }));
  await expect(html).toHaveAttribute('data-theme', 'contrast');
  await expect(body).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  expect(await focusRing()).toBe('#00e5ff');
  expect(await pressed()).toEqual(['High contrast']);
  await expect(plate).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'contrast');

  await clickAndLoad(page, page.getByRole('button', { name: 'Standard', exact: true }));
  await expect(html).not.toHaveAttribute('data-theme');
  await expect(body).toHaveCSS('background-color', 'rgb(233, 237, 243)');
  expect(await pressed()).toEqual(['Standard']);
  await expect(plate).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.reload();
  await expect(html).not.toHaveAttribute('data-theme');

  // The logo comes from the origin of the portal.
  const src = await page.locator('.rb-logo').evaluate((img) => (img as HTMLImageElement).src);
  expect(new URL(src).origin).toBe(BASE_URL);
  expect(
    await page.locator('.rb-logo').evaluate((img) => (img as HTMLImageElement).naturalWidth),
  ).toBeGreaterThan(0);
  const logo = await request.get(src);
  expect(logo.status()).toBe(200);
  expect(logo.headers()['content-type']).toBe('image/png');
});

test('TC-R1-38-29 renders the display settings on the server, also with no JavaScript', async ({
  request,
  browser,
}) => {
  // (a) The first paint has the theme.
  const a = await request.get('/', {
    headers: { cookie: 'prb_theme=contrast; prb_text_size=120' },
  });
  const htmlA = await a.text();
  const start = htmlA.indexOf('<html lang="en" data-theme="contrast" data-text-size="120"');
  expect(start).toBeGreaterThanOrEqual(0);
  expect(start).toBeLessThan(htmlA.indexOf('<body'));

  // (b) Values outside the closed lists give the defaults.
  const b = await request.get('/', { headers: { cookie: 'prb_theme=hindi; prb_text_size=150' } });
  const tagB = /<html[^>]*>/.exec(await b.text())?.[0] ?? '';
  expect(tagB).toMatch(/^<html lang="en"/);
  expect(tagB).not.toContain('data-theme');
  expect(tagB).not.toMatch(/data-text-size="(?!100")/);

  // (c) With no JavaScript, the form posts and the browser follows the 303.
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: V1280 });
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/`);
  const form = page.locator('form.rb-display');
  await expect(form).toHaveAttribute('action', '/display');
  await expect(form).toHaveAttribute('method', 'post');
  const posted = page.waitForResponse(
    (res) => res.url() === `${BASE_URL}/display` && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'A+ Larger text', exact: true }).click();
  expect((await posted).status()).toBe(303);
  await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
  await expect(page).toHaveURL(`${BASE_URL}/`);
  await context.close();

  // (d) With no JavaScript on a phone, the display buttons and the main links show, and the
  // 2 toggles (which need JavaScript) do not.
  const phone = await browser.newContext({ javaScriptEnabled: false, viewport: V390 });
  const small = await phone.newPage();
  await small.goto(`${BASE_URL}/`);
  await expect(small.locator('.rb-display-toggle')).toBeHidden();
  await expect(small.locator('.rb-menu-btn')).toBeHidden();
  await expect(small.getByRole('button', { name: 'A+ Larger text', exact: true })).toBeVisible();
  await expect(small.getByRole('button', { name: 'High contrast', exact: true })).toBeVisible();
  await expect(small.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(4);
  for (const link of await small
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link')
    .all()) {
    await expect(link).toBeVisible();
  }
  await phone.close();
});

test('TC-R1-38-30 POST /display sets only closed values, goes back on this site only and keeps no shared state', async ({
  request,
  playwright,
}) => {
  const post = (form: Record<string, string>) =>
    request.post('/display', { form, maxRedirects: 0 });
  const bodies: string[] = [];

  // (1) and (2): the same response 2 times.
  for (let i = 0; i < 2; i += 1) {
    const res = await post({ theme: 'contrast', returnTo: '/bn' });
    expect(res.status()).toBe(303);
    expect(res.headers()['location']).toBe('/bn');
    // next start runs with NODE_ENV=production: the cookie has Secure.
    expect(setCookies(res)).toEqual(['prb_theme=contrast; Path=/; HttpOnly; SameSite=Lax; Secure']);
    bodies.push(await res.text());
  }

  // (3) and (4): no open redirect.
  for (const returnTo of ['https://evil.example/', '//evil.example/x']) {
    const res = await post({ theme: 'dark', returnTo });
    expect(res.status()).toBe(303);
    expect(res.headers()['location']).toBe('/');
    bodies.push(await res.text());
  }

  // (5): no cookie for a value outside the closed lists.
  const bad = await post({ theme: '<script>', size: '150' });
  expect(bad.status()).toBe(303);
  expect(setCookies(bad).filter((c) => /^prb_(theme|text_size)=/.test(c))).toEqual([]);
  bodies.push(await bad.text());

  // (6): GET is not allowed.
  const get = await request.get('/display', { maxRedirects: 0 });
  expect(get.status()).toBe(405);
  bodies.push(await get.text());

  // (7): 2 posts at the same time; each sets only its own value.
  const [dark, light] = await Promise.all([post({ theme: 'dark' }), post({ theme: 'light' })]);
  expect(setCookies(dark)).toEqual(['prb_theme=dark; Path=/; HttpOnly; SameSite=Lax; Secure']);
  expect(setCookies(light)).toEqual(['prb_theme=light; Path=/; HttpOnly; SameSite=Lax; Secure']);
  bodies.push(await dark.text(), await light.text());

  const fresh = await playwright.request.newContext({ baseURL: BASE_URL });
  const third = await fresh.get('/');
  const tag = /<html[^>]*>/.exec(await third.text())?.[0] ?? '';
  expect(tag).not.toContain('data-theme');
  await fresh.dispose();

  for (const body of bodies) {
    expect(body).not.toMatch(/\n\s+at /);
    expect(body).not.toContain('node_modules');
  }
});
