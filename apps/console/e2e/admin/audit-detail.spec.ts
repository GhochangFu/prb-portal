// The detail page of 1 audit event and the chain status page (R1-28 Task 11): the fields and the
// old and new values side by side, "Back to the list" with the filter, a redacted value, Bengali
// data with lang="bn", the chain status of each ready database, and the 404 of an unknown event.
// Each test starts with audit.reset() and ends with it too (audit-world.ts).
import { auditWorld } from './audit-world';
import { CHECKS_58, FROM_1130, TO_1530, detailTerms, urlParams } from './audit-pages';
import { expect, test } from './fixtures';
import { signInInBrowser, tableOf, tableTexts } from './pages';

test.afterEach(async ({ world }) => {
  await auditWorld(world).reset();
});

test('TC-R1-28-76: the detail shows the fields and the old and new values side by side', async ({
  page,
  world,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  const sa1 = await world.seed('SA1');
  const pu1 = await world.seed('PU1');
  await audit.seedAE();
  await signInInBrowser(page, world, 'SA1');
  await page.goto(
    '/audit-log?from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30&actorRole=super_admin',
  );
  await page.getByRole('link', { name: 'View event 102' }).click();
  await expect(page).toHaveURL(/\/audit-log\/event\?/);
  const url = new URL(page.url());
  expect(url.pathname + url.search).toBe('/audit-log/event?db=central&id=102');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Audit event 102');

  const terms = await detailTerms(page);
  expect(terms.get('Time')).toBe('8 Dec 2026, 13:30:00 IST');
  expect(terms.get('Database')).toBe('Central');
  expect(terms.get('Actor')).toBe(sa1.id);
  expect(terms.get('Role')).toBe('Super admin');
  expect(terms.get('Action')).toBe('staff.role_change');
  expect(terms.get('Object')).toContain('staff');
  expect(terms.get('Object')).toContain(pu1.id);
  expect(terms.get('IP address')).toBe('203.0.113.8');
  expect(terms.get('Device')).toBe('prb-test/1.0');
  expect(terms.get('Reason')).toBe('Order 12/2026');
  expect(terms.get('Order number')).toBe('PRB/12/2026');
  expect(terms.get('Request ID')).toBe('None');
  expect(terms.has('Sequence')).toBe(true);
  expect(terms.has('Hash')).toBe(true);

  const { head, rows } = await tableTexts(tableOf(page, 'Old and new values'));
  expect(head).toEqual(['Field', 'Old value', 'New value', 'Changed']);
  expect(rows).toEqual([['role', 'prb_user', 'prb_admin', 'Yes']]);

  await page.getByRole('link', { name: 'Back to the list' }).click();
  await expect(page).toHaveURL(/\/audit-log\?/);
  const params = urlParams(page);
  expect(params.get('from')).toBe(FROM_1130);
  expect(params.get('to')).toBe(TO_1530);
  expect(params.get('actorRole')).toBe('super_admin');
  await expect(page.getByRole('link', { name: 'View event 102' })).toBeVisible();
});

test('TC-R1-28-77: a redacted value and Bengali text', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SB');
  await audit.seedAE();
  await signInInBrowser(page, world, 'SB');

  await page.goto('/audit-log/event?db=central&id=103');
  const { rows } = await tableTexts(tableOf(page, 'Old and new values'));
  expect(rows).toEqual([['aadhaar', 'None', 'Redacted (changed)', 'Yes']]);
  // No digit group of an Aadhaar number. The synthetic IDs (C1 is 11111111-…-111111111111) and the
  // hashes (hex) are not data of a person: they are taken out first.
  const shown = (await page.locator('main').innerText())
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '')
    .replace(/[0-9a-f]{64}/g, '');
  expect(shown).not.toMatch(/\d{4}\s?\d{4}\s?\d{4}/);

  await page.goto('/audit-log/event?db=central&id=105');
  for (const text of ['শেখ রহমান', 'ভুল তথ্য সংশোধন']) {
    const nfc = text.normalize('NFC');
    const element = page.locator('main [lang="bn"]').filter({ hasText: nfc });
    await expect(element).toHaveCount(1);
    expect(await element.innerText()).toBe(nfc);
  }
  await expect(page.locator('header [lang="bn"]').filter({ hasText: 'সৌরভ পাল' })).toHaveCount(1);
});

test('TC-R1-28-80: the chain status page', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('PA1');
  await audit.seedChecks(CHECKS_58);
  await signInInBrowser(page, world, 'PA1');

  await page.goto('/audit-log/chains');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Audit chain status');
  expect(await page.title()).toBe('Audit chain status – WBPRB Admin Console');
  const { head, rows } = await tableTexts(tableOf(page, 'Audit chains'));
  expect(head).toEqual(['Database', 'Table', 'Last anchor', 'Last check', 'Result', 'Reason']);
  expect(rows.map((row) => [row[0], row[1]])).toEqual([
    ['Central', 'audit_event'],
    ['Central', 'audit_change'],
    ['kpsi26', 'audit_event'],
    ['kpsi26', 'audit_change'],
    ['wbpc26', 'audit_event'],
    ['wbpc26', 'audit_change'],
  ]);
  for (const row of rows) expect(row[2]).toBe('Not recorded');
  expect(rows[0]?.slice(3)).toEqual(['8 Dec 2026, 14:40:00 IST', 'OK', 'None']);
  expect(rows[3]?.slice(3)).toEqual([
    '8 Dec 2026, 14:40:00 IST',
    'Broken',
    'prev_hash_mismatch (first broken sequence 42)',
  ]);
  expect(rows[4]?.[4]).toBe('Not reachable');
  for (const index of [1, 2, 5]) {
    expect(rows[index]?.slice(3)).toEqual(['No data', 'No data', 'No data']);
  }
  await expect(page.getByRole('link', { name: 'Back to the audit log' })).toHaveAttribute(
    'href',
    '/audit-log',
  );
});

test('R1-28 support: an unknown event shows "Audit event not found" with the status 404', async ({
  page,
  world,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await signInInBrowser(page, world, 'SA1');
  for (const path of [
    '/audit-log/event?db=central&id=999999',
    '/audit-log/event?db=central&id=abc',
  ]) {
    const answer = await page.goto(path);
    expect(answer?.status(), path).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Audit event not found');
    expect(await page.locator('body').innerText()).not.toContain('abc');
  }
});
