// The list page of the audit log (R1-28 Task 10): the navigation entry, the access, the filters in
// the URL, a bad filter, the keyset paging, and the empty and error states. Each test starts with
// audit.reset() (audit-world.ts) and ends with it too, so the next spec has prb_app INSERT on
// audit_event and kpc26 with its server again.
import { expectNoAxeViolations } from '../helpers';
import { auditWorld } from './audit-world';
import {
  BAD_FILTER,
  CANNOT_SHOW,
  FROM_1130,
  NO_ACCESS,
  TECHNICAL,
  TO_1530,
  UUID,
  eventLinkItems,
  eventLinks,
  field,
  urlParams,
} from './audit-pages';
import { expect, test } from './fixtures';
import { navLinks, signInInBrowser, tableOf, tableTexts } from './pages';

test.afterEach(async ({ world }) => {
  await auditWorld(world).reset();
});

test('TC-R1-28-71: a PRB admin opens the audit log from the navigation', async ({
  page,
  world,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('PA1');
  await audit.seedAE();
  await signInInBrowser(page, world, 'PA1');
  await navLinks(page).filter({ hasText: 'Audit log' }).click();

  await expect(page).toHaveURL(/\/audit-log$/);
  expect(new URL(page.url()).pathname).toBe('/audit-log');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Audit log');
  await expect(navLinks(page).filter({ hasText: 'Audit log' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(field(page, 'Database')).toHaveValue('central');
  await expect(field(page, 'Database').locator('option:checked')).toHaveText('Central');
  await expect(field(page, 'From (IST)')).toHaveValue('2026-12-07T15:30');
  await expect(field(page, 'To (IST)')).toHaveValue('2026-12-08T15:30');
  const { head, rows } = await tableTexts(tableOf(page, 'Audit events'));
  expect(head).toEqual([
    'Time',
    'Actor',
    'Role',
    'Action',
    'Object',
    'IP address',
    'Reason',
    'Details',
  ]);
  expect(rows).toHaveLength(5);
  expect(rows[0]?.[0]).toBe('8 Dec 2026, 15:20:00 IST');
  expect(rows[0]?.[2]).toBe('No login');
  expect(rows[0]?.[3]).toBe('account.register');
  await expect(page.getByRole('link', { name: 'Export CSV' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Chain status' })).toHaveAttribute(
    'href',
    '/audit-log/chains',
  );
});

test('TC-R1-28-72: a staff member without the permission sees no menu entry and gets 403', async ({
  page,
  world,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('PU1');
  await audit.seedAE();
  await signInInBrowser(page, world, 'PU1');
  await expect(navLinks(page).filter({ hasText: 'Audit log' })).toHaveCount(0);
  for (const path of [
    '/audit-log',
    '/audit-log/event?db=central&id=102',
    '/audit-log/chains',
    '/audit-log/export?db=central',
  ]) {
    const answer = await page.goto(path);
    expect(answer?.status(), path).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
    const body = await page.locator('body').innerText();
    for (const text of ['ANITA ROY', '203.0.113.', '198.51.100.', 'staff.role_change']) {
      expect(body.includes(text), `${path} ${text}`).toBe(false);
    }
  }
  await expectNoAxeViolations(page);
});

test('TC-R1-28-73: the filters go into the URL and the fields keep the values', async ({
  page,
  world,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await audit.seedAD();
  await signInInBrowser(page, world, 'SA1');
  await page.goto('/audit-log');

  await field(page, 'Database').selectOption('kpsi26');
  await field(page, 'Actor role').selectOption({ label: 'Candidate' });
  await field(page, 'From (IST)').fill('2026-12-08T11:30');
  await field(page, 'To (IST)').fill('2026-12-08T15:30');
  await field(page, 'Object type').fill('application');
  await field(page, 'Object ID').fill('A-0001');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/objectId=A-0001/);
  // The new page is there before its table is read.
  await expect(page.getByRole('status').filter({ hasText: 'shown' })).toHaveText('1 event shown.');

  const params = urlParams(page);
  expect(params.get('db')).toBe('kpsi26');
  expect(params.get('actorRole')).toBe('candidate');
  expect(params.get('from')).toBe(FROM_1130);
  expect(params.get('to')).toBe(TO_1530);
  expect(params.get('objectType')).toBe('application');
  expect(params.get('objectId')).toBe('A-0001');
  expect(page.url()).toContain('%2B05:30');
  const { rows } = await tableTexts(tableOf(page, 'Audit events'));
  expect(rows).toHaveLength(1);
  expect(rows[0]?.[3]).toBe('application.draft_saved');
  await expect(field(page, 'Database')).toHaveValue('kpsi26');
  await expect(field(page, 'Actor role')).toHaveValue('candidate');
  await expect(field(page, 'From (IST)')).toHaveValue('2026-12-08T11:30');
  await expect(field(page, 'To (IST)')).toHaveValue('2026-12-08T15:30');
  await expect(field(page, 'Object type')).toHaveValue('application');
  await expect(field(page, 'Object ID')).toHaveValue('A-0001');

  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/\/audit-log$/);
  const url = new URL(page.url());
  expect(url.pathname + url.search).toBe('/audit-log');
  await expect(field(page, 'Database')).toHaveValue('central');
  await expect(field(page, 'Actor role')).toHaveValue('');
  await expect(field(page, 'From (IST)')).toHaveValue('2026-12-07T15:30');
  await expect(field(page, 'To (IST)')).toHaveValue('2026-12-08T15:30');
  await expect(field(page, 'Object type')).toHaveValue('');
  await expect(field(page, 'Object ID')).toHaveValue('');
});

test('TC-R1-28-74: a bad filter shows an error summary with no technical detail', async ({
  page,
  world,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await signInInBrowser(page, world, 'SA1');
  // [path, the label of the bad field (null: no field is known, 1 general message)]. The last path
  // passes the checks of the console and gets a 400 of the admin group (a cursor of no filter).
  for (const [path, label] of [
    ['/audit-log?from=yesterday&to=2026-12-08T15:30:00.000%2B05:30', 'From (IST)'],
    ['/audit-log?actorRole=boss', 'Actor role'],
    ['/audit-log?limit=0', null],
    ['/audit-log?cursor=abc.0123456789abcdef', null],
  ] as const) {
    const answer = await page.goto(path);
    expect(answer?.status(), path).toBe(200);
    const summary = page.locator('.rb-errsum');
    await expect(summary.getByRole('heading')).toHaveText('There is a problem');
    await expect(summary).toContainText(BAD_FILTER);
    await expect(summary).toBeFocused();
    await expect(page).toHaveTitle(/^Error: /);
    await expect(field(page, 'Database')).toBeVisible();
    await expect(field(page, 'Database')).toHaveValue('central');
    const invalid = page.locator('form [aria-invalid="true"]');
    if (label === null) {
      // Review fix 3: no field is marked when the bad field is not known.
      await expect(invalid, path).toHaveCount(0);
    } else {
      // Review fix 3: the summary links to the bad field, which has aria-invalid and the message.
      const bad = field(page, label);
      const id = await bad.getAttribute('id');
      await expect(summary.getByRole('link', { name: BAD_FILTER }), path).toHaveAttribute(
        'href',
        `#${String(id)}`,
      );
      await expect(invalid, path).toHaveCount(1);
      await expect(bad, path).toHaveAttribute('aria-invalid', 'true');
      await expect(bad, path).toHaveAccessibleDescription(BAD_FILTER);
      await summary.getByRole('link', { name: BAD_FILTER }).click();
      await expect(bad, path).toBeFocused();
    }
    const body = await page.locator('body').innerText();
    for (const text of TECHNICAL) expect(body.includes(text), `${path} ${text}`).toBe(false);
  }
  const answer = await page.goto('/audit-log?db=zz99');
  expect(answer?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Drive not found');
  const body = await page.locator('body').innerText();
  for (const text of TECHNICAL) expect(body.includes(text), text).toBe(false);
});

test('TC-R1-28-75: the paging links keep the filter', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedEvents(
    'central',
    [501, 502, 503, 504, 505, 506, 507].map((id, index) => ({
      id,
      recordedAt: new Date(Date.parse('2026-12-08T07:00:00.000Z') + index * 60_000).toISOString(),
    })),
  );
  await signInInBrowser(page, world, 'SA1');
  const keepsFilter = (): void => {
    const params = urlParams(page);
    expect(params.get('from')).toBe(FROM_1130);
    expect(params.get('to')).toBe(TO_1530);
    expect(params.get('limit')).toBe('3');
  };
  const noTotal = async (): Promise<void> => {
    const body = await page.locator('main').innerText();
    expect(body).not.toContain('of 7');
    expect(body).not.toContain('7 events');
  };

  await page.goto(
    '/audit-log?from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30&limit=3',
  );
  expect(await eventLinks(page)).toEqual(['View event 507', 'View event 506', 'View event 505']);
  await expect(page.getByRole('link', { name: 'First page' })).toHaveCount(0);
  await noTotal();

  await page.getByRole('link', { name: 'Next page' }).click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(eventLinkItems(page)).toHaveText([
    'View event 504',
    'View event 503',
    'View event 502',
  ]);
  keepsFilter();
  await noTotal();

  await page.getByRole('link', { name: 'Next page' }).click();
  await expect(page.getByRole('link', { name: 'View event 501' })).toBeVisible();
  expect(await eventLinks(page)).toEqual(['View event 501']);
  await expect(page.getByRole('link', { name: 'Next page' })).toHaveCount(0);
  keepsFilter();
  await noTotal();

  await page.getByRole('link', { name: 'First page' }).click();
  await expect(page).not.toHaveURL(/cursor=/);
  await expect(eventLinkItems(page)).toHaveText([
    'View event 507',
    'View event 506',
    'View event 505',
  ]);
  keepsFilter();
});

test('TC-R1-28-78: the empty state and the error states', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await signInInBrowser(page, world, 'SA1');

  // (a) No row in the range.
  await page.goto('/audit-log');
  await expect(page.getByRole('heading', { name: 'No audit events' })).toBeVisible();
  await expect(page.locator('main')).toContainText('No audit events match these filters.');
  await expect(page.locator('main table')).toHaveCount(0);
  await expectNoAxeViolations(page);

  // (b) A ready drive whose database does not answer.
  await audit.closeDrive('kpc26');
  await page.goto('/audit-log?db=kpc26');
  await expect(page.locator('main').getByRole('alert')).toContainText(
    'The database of drive kpc26 is not reachable now. Try again later.',
  );
  await expectNoAxeViolations(page);
  await field(page, 'Database').selectOption({ label: 'Central' });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No audit events' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('not reachable');

  // (c) The read event cannot be written: no data.
  await audit.revokeEventInsert();
  await page.goto('/audit-log');
  await expect(page.locator('main')).toContainText(CANNOT_SHOW);
  await expect(page.locator('main')).toContainText(UUID);
  const body = await page.locator('body').innerText();
  for (const text of ['    at ', 'insert', 'permission denied', 'internal_error']) {
    expect(body.includes(text), text).toBe(false);
  }
  await expectNoAxeViolations(page);
});
