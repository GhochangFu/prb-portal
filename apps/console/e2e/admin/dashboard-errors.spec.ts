// An error of the dashboard page shows no technical detail (R1-24 Task 10, design §16). The
// forwarder gives an answer of the wrong form, so the page throws: no test hook in the product.
import { TEXT } from '../../lib/messages';
import { hasFigure } from './dashboard-pages';
import { expect, test } from './fixtures';
import { T0, TAP_PORT } from './ports';

const NO_REDIRECT = { maxRedirects: 0 };
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const FAULT = {
  method: 'GET',
  path: '/admin/v1/dashboard/drives',
  status: 200,
  body: 'db password=x',
};

test('TC-R1-24-71 an error of the page gives 500 with the request ID and no detail', async ({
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
  await control.fault(FAULT);
  const res = await request.get('/dashboard?drive=kpsi26', NO_REDIRECT);
  expect(res.status()).toBe(500);
  const body = await res.text();
  for (const detail of [
    'db password=x',
    'node_modules',
    '   at ',
    '.tsx',
    `127.0.0.1:${String(TAP_PORT)}`,
  ]) {
    expect(body.includes(detail), detail).toBe(false);
  }
  // No figure of kpsi26 (165 applications). The body has the random request ID.
  expect(hasFigure(body, '165')).toBe(false);

  await control.clock(T0 + 30_000);
  await world.logIn(page, 'PA1');
  await control.fault(FAULT);
  const answer = await page.goto('/dashboard?drive=kpsi26');
  expect(answer?.status()).toBe(500);
  await expect(page.locator('header').first()).toBeVisible();
  await expect(page.locator('footer').first()).toBeVisible();
  await expect(page.locator('main')).toContainText(TEXT.unavailable);
  await expect(page.locator('main')).toContainText(new RegExp(`Request ID: ${UUID}`));
  await expect(page.locator('body')).not.toContainText('db password=x');
});
