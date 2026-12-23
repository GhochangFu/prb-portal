// The staff account pages with no JavaScript (R1-106 Task 6, TC-R1-106-32): a grant with a form
// error, the same grant again, a revoke, the list with its filters, and the text of /staff/new.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { tableOf, tableTexts } from './pages';
import {
  accountUrl,
  actionPath,
  auditedOnce,
  confirm,
  control,
  grantRows,
  noticeOf,
  openPage,
  staffPage,
  staffPath,
} from './staff-pages';

const CODE = 'verification.work';

// The scope of the grant: the drive kpc26 and the board B1.
async function fillScope(page: Page): Promise<void> {
  await control(page, 'drive').selectOption('kpc26');
  await control(page, 'board').fill('B1');
}

test('TC-R1-106-32 the grant, the revoke and the filters work with no JavaScript', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  for (const name of ['SA1', 'PA1', 'PU1', 'PU6', 'VO1'] as const) await world.seed(name);
  const { id } = world.seeded('PU1');
  const page = await staffPage(browser, world, 'SA1', { javaScriptEnabled: false });
  try {
    await test.step('the list and its filters', async () => {
      await openPage(page, '/staff');
      await expect(tableOf(page, 'Staff accounts').locator('tbody tr')).toHaveCount(5);
      await expect(page.locator('main input[type="search"]')).toHaveCount(0);
      await control(page, 'role').selectOption('prb_user');
      await control(page, 'state').selectOption('active');
      await page.getByRole('button', { name: 'Apply the filters', exact: true }).click();
      await expect(page).toHaveURL('/staff?role=prb_user&state=active');
      const { rows } = await tableTexts(tableOf(page, 'Staff accounts'));
      expect(rows.map((row) => row[1]).sort()).toEqual([
        world.seeded('PU1').email,
        world.seeded('PU6').email,
      ]);
      await expect(control(page, 'role')).toHaveValue('prb_user');
      await expect(control(page, 'state')).toHaveValue('active');
    });

    await test.step('an empty reason keeps the permission', async () => {
      await page
        .getByRole('main')
        .getByRole('link', { name: world.seeded('PU1').name, exact: true })
        .click();
      await expect(page).toHaveURL(staffPath(id));
      await page.getByRole('link', { name: 'Give a permission', exact: true }).click();
      await expect(page).toHaveURL(actionPath(id, 'grant'));
      await control(page, 'code').selectOption({ label: 'Verify applications' });
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page).toHaveURL(`${actionPath(id, 'grant')}?code=${CODE}`);
      await fillScope(page);
      await confirm(page, 'grant', '');
      await expect(page.locator('.rb-errsum')).toContainText('Enter a reason');
      await expect(page).toHaveTitle(/^Error: /);
      const url = new URL(page.url());
      expect(url.pathname).toBe(actionPath(id, 'grant'));
      expect(url.searchParams.getAll('code')).toEqual([CODE]);
      expect(url.searchParams.getAll('error')).toEqual(['reason_required']);
      expect(await grantRows(world, id, CODE)).toEqual([]);
    });

    await test.step('the grant with a reason', async () => {
      await fillScope(page);
      await confirm(page, 'grant');
      await expect(page).toHaveURL(accountUrl(id, 'notice', 'permission-given'));
      await expect(noticeOf(page)).toHaveText('The permission is given.');
      const grants = await grantRows(world, id, CODE);
      expect(grants).toMatchObject([
        { drive_code: 'kpc26', board_code: 'B1', venue_code: null, revoked_at: null },
      ]);
      const event = await auditedOnce(world, 'staff.permission_grant', id);
      expect(event.new_value).toEqual({
        grantId: grants[0]?.id,
        code: CODE,
        driveCode: 'kpc26',
        boardCode: 'B1',
        venueCode: null,
      });
    });

    await test.step('the same grant again changes nothing', async () => {
      await openPage(page, `${actionPath(id, 'grant')}?code=${CODE}`);
      await fillScope(page);
      await confirm(page, 'grant');
      await expect(page).toHaveURL(accountUrl(id, 'refusal', 'grant-exists'));
      await expect(noticeOf(page)).toHaveText(
        'No change: the account already has this permission in this scope.',
      );
      expect(await grantRows(world, id, CODE)).toHaveLength(1);
      expect(await world.auditCount('staff.permission_grant')).toBe(1);
    });

    await test.step('the revoke keeps the row', async () => {
      const [before] = await grantRows(world, id, 'helpdesk.search');
      await page
        .getByRole('link', {
          name: 'Remove Search for a candidate (helpdesk) (Drive kpsi26)',
          exact: true,
        })
        .click();
      await expect(page).toHaveURL(`${actionPath(id, 'revoke')}?grant=${String(before?.id)}`);
      await confirm(page, 'revoke');
      await expect(page).toHaveURL(accountUrl(id, 'notice', 'permission-removed'));
      await expect(noticeOf(page)).toHaveText('The permission is removed.');
      const after = await grantRows(world, id, 'helpdesk.search');
      expect(after).toHaveLength(1);
      expect(after[0]?.id).toBe(before?.id);
      expect(after[0]?.revoked_at).toBeInstanceOf(Date);
      const event = await auditedOnce(world, 'staff.permission_revoke', id);
      expect(event.old_value).toEqual({
        grantId: before?.id,
        code: 'helpdesk.search',
        driveCode: 'kpsi26',
        boardCode: null,
        venueCode: null,
      });
    });

    await test.step('/staff/new says that it needs JavaScript', async () => {
      await openPage(page, '/staff/new');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('New staff account');
      // The text engine of Playwright skips a noscript element, so the test reads its text itself.
      const notice = page.locator('main noscript');
      await expect(notice).toBeVisible();
      expect(await notice.evaluate((element) => element.textContent)).toContain(
        'This page needs JavaScript. Switch it on and load the page again.',
      );
      await expect(page.locator('main form')).toHaveCount(0);
      expect(new URL(page.url()).search).toBe('');
    });
  } finally {
    await page.context().close();
  }
});
