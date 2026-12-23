// The changes of a staff account in the browser (R1-106 Task 6, TC-R1-106-31, -33): each change
// needs a reason, shows its notice and the new state, and writes 1 audit row; 2 persons at the same
// time, and an old page, get the refusal of the admin group in plain words.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, UA } from './ports';
import {
  REASON,
  STAFF_API,
  accountRow,
  accountUrl,
  actionPath,
  auditedOnce,
  confirm,
  control,
  detailOf,
  endGrants,
  hasSecret,
  logLines,
  noticeOf,
  openAction,
  openPage,
  recordUrls,
  showsText,
  staffPage,
  staffPath,
} from './staff-pages';
import { ME, type Row } from './world';

test('TC-R1-106-31 unlock, second factor, role, disable and enable, each with 1 audit row', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  await world.seed('SA1');
  await world.seed('SA2');
  await world.seed('VO1');
  const { id } = await world.seed('PU4');
  await endGrants(world, 'PU4');
  // PU4 has a session, then 1 failed login.
  const old = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const other = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const page = await staffPage(browser, world, 'SA1');
  try {
    await world.logIn({ request: old }, 'PU4');
    expect((await world.stepOne({ request: other }, 'PU4', 'wrong-password-123')).status()).toBe(
      401,
    );
    expect((await old.get(ME)).status()).toBe(200);
    const urls = recordUrls(page);
    const main = page.getByRole('main');

    await test.step('TC-R1-106-11 the search box filters the rows, and its text is in no URL', async () => {
      await page.goto('/staff');
      const box = main.getByRole('searchbox', { name: 'Search by name or e-mail', exact: true });
      const rows = main.locator('tbody tr');
      await expect(box).toBeVisible();
      await expect(rows).toHaveCount(4);
      await box.fill('  PU4@prb ');
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(world.seeded('PU4').email);
      await expect(main.getByRole('status')).toHaveText('1 of 4 accounts shown.');
      await box.press('Enter');
      expect(new URL(page.url()).search).toBe('');
      expect(urls.some((url) => /pu4(@|%40)/i.test(url))).toBe(false);
    });

    // 1 change from the account page: the notice has the focus, and the action has 1 audit row.
    const change = async (
      action: 'login-unlock' | 'totp-reset' | 'role' | 'disable' | 'enable',
      expected: { key: string; notice: string; audit: string },
    ): Promise<Row> => {
      await openAction(page, id, action);
      if (action === 'role') await control(page, 'role').selectOption('prb_admin');
      await confirm(page, action);
      await expect(page).toHaveURL(accountUrl(id, 'notice', expected.key));
      await expect(noticeOf(page)).toHaveText(expected.notice);
      await expect(noticeOf(page)).toBeFocused();
      return auditedOnce(world, expected.audit, id);
    };

    await openPage(page, staffPath(id));
    await expect(main).toContainText('1 failed try.');
    await expect(main).toContainText('This account has no permissions.');

    const unlock = await change('login-unlock', {
      key: 'login-unlocked',
      notice: 'The login is unlocked.',
      audit: 'staff.login_unlock',
    });
    expect(unlock.old_value).toMatchObject({ failures: 1 });
    expect(unlock.new_value).toEqual({ by: 'unlock' });
    await expect(main).toContainText('Not locked. 0 failed tries.');

    await change('totp-reset', {
      key: 'second-factor-reset',
      notice: 'The second factor is reset. The sessions of the account ended.',
      audit: 'staff.totp_reset',
    });
    await expect(detailOf(page, 'Second factor')).toHaveText('Off');
    expect((await old.get(ME)).status()).toBe(401);

    const role = await change('role', {
      key: 'role-changed',
      notice: 'The role is changed.',
      audit: 'staff.role_change',
    });
    expect(role.old_value).toEqual({ role: 'prb_user' });
    expect(role.new_value).toEqual({ role: 'prb_admin' });
    await expect(detailOf(page, 'Role')).toHaveText('PRB admin');

    const disable = await change('disable', {
      key: 'disabled',
      notice: 'The account is disabled. Its sessions ended.',
      audit: 'staff.disable',
    });
    expect(disable.old_value).toEqual({ status: 'active' });
    expect(disable.new_value).toEqual({ status: 'disabled' });
    await expect(detailOf(page, 'State')).toHaveText('Disabled');

    const enable = await change('enable', {
      key: 'enabled',
      notice: 'The account is enabled.',
      audit: 'staff.enable',
    });
    expect(enable.old_value).toEqual({ status: 'disabled' });
    expect(enable.new_value).toEqual({ status: 'active' });
    await expect(detailOf(page, 'State')).toHaveText('Active');

    expect(await accountRow(world, id)).toMatchObject({
      role: 'prb_admin',
      status: 'active',
      totp_enabled_at: null,
    });
    // The second factor reset found no login lock: the unlock before it has the only row.
    expect(await world.auditCount('staff.login_unlock')).toBe(1);
    expect(hasSecret(urls, REASON)).toBe(false);
    expect(hasSecret(await logLines(world), REASON)).toBe(false);
  } finally {
    await page.context().close();
    await old.dispose();
    await other.dispose();
  }
});

// The outcome of a submit: the query key and the text of the account page.
async function outcomeOf(page: Page, id: string): Promise<{ query: string; text: string }> {
  await expect(page).toHaveURL((url) => url.pathname === staffPath(id) && url.search !== '');
  await expect(noticeOf(page)).toBeVisible();
  return {
    query: new URL(page.url()).search,
    text: (await noticeOf(page).innerText()).trim(),
  };
}

test('TC-R1-106-33 2 persons disable at the same time; an old role page after a new grant', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  for (const name of ['SA1', 'SA2', 'PU1', 'PU6'] as const) await world.seed(name);
  await endGrants(world, 'PU6');
  const pu1 = world.seeded('PU1').id;
  const pu6 = world.seeded('PU6').id;
  const sa1 = await staffPage(browser, world, 'SA1');
  const sa2 = await staffPage(browser, world, 'SA2');
  try {
    // The role page of PU6 is open before the grant.
    const rolePage = await sa1.context().newPage();
    await openPage(rolePage, actionPath(pu6, 'role'));
    await expect(control(rolePage, 'role')).toBeVisible();

    for (const page of [sa1, sa2]) {
      await openPage(page, actionPath(pu1, 'disable'));
      await expect(control(page, 'reason')).toBeVisible();
    }
    await Promise.all([sa1, sa2].map((page) => confirm(page, 'disable')));
    const outcomes = [await outcomeOf(sa1, pu1), await outcomeOf(sa2, pu1)];
    expect(outcomes.sort((a, b) => a.query.localeCompare(b.query))).toEqual([
      { query: '?notice=disabled', text: 'The account is disabled. Its sessions ended.' },
      {
        query: '?refusal=already-disabled',
        text: 'No change: the account is already disabled. Its sessions ended.',
      },
    ]);
    expect((await accountRow(world, pu1))?.status).toBe('disabled');
    expect(await world.auditCount('staff.disable')).toBe(1);

    // The retry after an error: the form is there, and it makes no second change.
    await openPage(sa1, actionPath(pu1, 'disable'));
    await showsText(sa1, 'send this form again');
    await confirm(sa1, 'disable');
    expect((await outcomeOf(sa1, pu1)).query).toBe('?refusal=already-disabled');
    expect(await world.auditCount('staff.disable')).toBe(1);

    const given = await sa2.request.post(`${STAFF_API}/${pu6}/permissions`, {
      headers: { origin: E2E_ORIGIN },
      data: { code: 'helpdesk.search', driveCode: 'kpsi26', reason: REASON },
    });
    expect(given.status()).toBe(201);
    await control(rolePage, 'role').selectOption('prb_admin');
    await confirm(rolePage, 'role');
    expect(await outcomeOf(rolePage, pu6)).toEqual({
      query: '?refusal=grants-exist',
      text: 'Remove the permissions first. Then you can change the role.',
    });
    expect((await accountRow(world, pu6))?.role).toBe('prb_user');
    expect(await world.auditCount('staff.role_change')).toBe(0);
  } finally {
    await sa1.context().close();
    await sa2.context().close();
  }
});
