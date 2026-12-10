// The code screen of the console (R1-24 Task 9): /sign-in/code with the TOTP code or a recovery
// code, the end of the pending state and 2 submits of 1 code.
import { randomUUID } from 'node:crypto';
import {
  normalizeRecoveryCode,
  recoveryCodeHash,
  recoveryCodeKey,
  totpCode,
  totpStepOf,
} from '@prb/staff';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stepOneInBrowser } from './pages';
import { T0 } from './ports';
import { readState } from './state';
import { SECOND_FACTOR, STAFF_COOKIE, type World } from './world';

const WRONG_CODE = 'The code is not correct. Enter the 6-digit code from your authenticator app.';
const R1 = 'ABCD-EFGH-JKMN';

// The status of the next POST /admin/v1/session/second-factor of the page.
function secondFactorAnswer(page: Page): Promise<number> {
  return page
    .waitForResponse(
      (res) => new URL(res.url()).pathname === SECOND_FACTOR && res.request().method() === 'POST',
    )
    .then((res) => res.status());
}

// The POST bodies of /admin/v1/session/second-factor that the page sends.
function secondFactorBodies(page: Page): unknown[] {
  const bodies: unknown[] = [];
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === SECOND_FACTOR && req.method() === 'POST') {
      bodies.push(req.postDataJSON());
    }
  });
  return bodies;
}

// 10 recovery codes of the account, R1 first, as the enrolment of R1-07 stores them.
async function addRecoveryCodes(world: World, accountId: string): Promise<void> {
  const totpKey = Buffer.from(readState()?.env.PRB_E2E_TOTP_KEY ?? '', 'base64');
  const key = recoveryCodeKey(totpKey);
  const codes = [
    R1,
    ...Array.from({ length: 9 }, (_, i) => `ABCD-EFGH-JK${String(i).padStart(2, '0')}`),
  ];
  await world.central(async (client) => {
    await client.query('set session_replication_role = replica');
    for (const code of codes) {
      const normal = normalizeRecoveryCode(code);
      if (normal === undefined) throw new Error(`not a recovery code: ${code}`);
      await client.query(
        'insert into public.staff_recovery_code (id, account_id, code_hash, created_at, used_at) values ($1::uuid, $2::uuid, $3, now(), null)',
        [randomUUID(), accountId, recoveryCodeHash(key, accountId, normal)],
      );
    }
  });
}

async function continueWith(page: Page, code: string): Promise<number> {
  await page.getByRole('textbox', { name: /^(Code|Recovery code)$/ }).fill(code);
  const status = secondFactorAnswer(page);
  await page.getByRole('button', { name: 'Continue' }).click();
  return status;
}

test('TC-R1-24-10 a wrong code gives the text and an empty field; the right code signs in', async ({
  page,
  world,
}) => {
  await world.seed('PA1');
  await stepOneInBrowser(page, world, 'PA1');
  expect(await continueWith(page, '000000')).toBe(401);
  await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(
    WRONG_CODE,
  );
  expect(new URL(page.url()).pathname).toBe('/sign-in/code');
  const field = page.getByRole('textbox', { name: 'Code', exact: true });
  await expect(field).toHaveValue('');
  await expect(field).toHaveAttribute('aria-invalid', 'true');

  expect(await continueWith(page, await world.code('PA1'))).toBe(204);
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
});

test('TC-R1-24-12 a recovery code goes as recoveryCode and works 1 time', async ({
  page,
  world,
}) => {
  const pa1 = await world.seed('PA1');
  await addRecoveryCodes(world, pa1.id);
  const bodies = secondFactorBodies(page);

  await stepOneInBrowser(page, world, 'PA1');
  await page.getByRole('button', { name: 'Use a recovery code' }).click();
  await expect(page.getByRole('textbox', { name: 'Recovery code', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Code', exact: true })).toHaveCount(0);
  expect(await continueWith(page, 'abcdefghjkmn')).toBe(204);
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  expect(bodies).toEqual([{ recoveryCode: 'abcdefghjkmn' }]);

  await page.goto('/sign-out');
  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in\?notice=signed-out$/);
  await stepOneInBrowser(page, world, 'PA1');
  await page.getByRole('button', { name: 'Use a recovery code' }).click();
  expect(await continueWith(page, R1)).toBe(401);
  await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(
    WRONG_CODE,
  );
  await expect(page.getByRole('textbox', { name: 'Recovery code', exact: true })).toBeVisible();
});

test('TC-R1-24-13 a code after the end of the pending state goes back to /sign-in', async ({
  page,
  world,
  control,
}) => {
  await control.mStart({ STAFF_PENDING_SECONDS: '60' });
  await control.clock(T0);
  await world.seed('PA1');
  await stepOneInBrowser(page, world, 'PA1');
  await control.clock(T0 + 61_000);
  const secret = world.seeded('PA1').totpSecret ?? '';
  expect(await continueWith(page, totpCode(secret, totpStepOf(T0 + 61_000)))).toBe(401);
  await expect(page).toHaveURL(/\/sign-in\?notice=pending-ended$/);
  await expect(
    page.getByText('The time to enter the code has ended. Sign in again.'),
  ).toBeVisible();
  expect((await page.context().cookies()).some((cookie) => cookie.name === STAFF_COOKIE)).toBe(
    false,
  );
});

test('TC-R1-24-15 a double click and 2 pages send the code 1 time each', async ({
  page,
  context,
  world,
  control,
}) => {
  await control.clock(T0);
  await world.seed('PA1');

  // (a) A double click on "Continue".
  const bodies = secondFactorBodies(page);
  await stepOneInBrowser(page, world, 'PA1');
  await page.getByRole('textbox', { name: 'Code', exact: true }).fill(await world.code('PA1'));
  await page.getByRole('button', { name: 'Continue' }).dblclick();
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  expect(bodies).toHaveLength(1);

  // (b) 2 pages of the context submit the same code (of a new time step) at the same time.
  await control.clock(T0 + 30_000);
  await stepOneInBrowser(page, world, 'PA1');
  const other = await context.newPage();
  await other.goto('/sign-in/code');
  const code = await world.code('PA1');
  for (const p of [page, other])
    await p.getByRole('textbox', { name: 'Code', exact: true }).fill(code);
  await Promise.all([page, other].map((p) => p.getByRole('button', { name: 'Continue' }).click()));
  const outcomes = await Promise.all(
    [page, other].map(async (p) => {
      const signedIn = p.waitForURL(/\/dashboard(\?|$)/).then(() => 'dashboard');
      const refused = p
        .getByRole('alert')
        .filter({ hasText: WRONG_CODE })
        .waitFor()
        .then(() => 'refused');
      return Promise.race([signedIn, refused]);
    }),
  );
  expect(outcomes).toContain('dashboard');
  const cookies = (await context.cookies()).filter((cookie) => cookie.name === STAFF_COOKIE);
  expect(cookies).toHaveLength(1);
});
