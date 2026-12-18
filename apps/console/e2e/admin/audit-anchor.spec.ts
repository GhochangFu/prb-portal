// R1-65 and R1-43 on the audit chain status page: the time of the last anchor of each chain (from
// the run rows of the anchor job), "Not recorded" only for a chain with no anchored run row, and
// the text of the rows that a windowed check did not check. The e2e stack has no write-once store,
// so the test adds the run rows of a run at R1 (plan change of TC-R1-65-26). Each test starts with
// audit.reset() and ends with it too (audit-world.ts).
import { expectNoAxeViolations } from '../helpers';
import { auditWorld, type SeedCheck, type SeedRun } from './audit-world';
import { NO_ACCESS } from './audit-pages';
import { control } from './control';
import { expect, test } from './fixtures';
import { signInInBrowser, tableOf, tableTexts } from './pages';

// R1 of the test-case file: 2026-12-17T10:05:00+05:30.
const R1 = '2026-12-17T04:35:00.000Z';
const R1_IST = '17 Dec 2026, 10:05:00 IST';
const CLOCK = Date.parse('2026-12-17T05:00:00.000Z');
const NOT_CHECKED = 'Rows before seq 90 were not checked';

const L0_CHAINS: readonly [string, string][] = [
  ['prb_central', 'audit_event'],
  ['prb_central', 'audit_change'],
  ['prb_drive_kpsi26', 'audit_event'],
  ['prb_drive_kpsi26', 'audit_change'],
  ['prb_drive_wbpc26', 'audit_event'],
  ['prb_drive_wbpc26', 'audit_change'],
];

const RUN_R1: SeedRun[] = L0_CHAINS.map(([databaseName, tableName], index) => ({
  runAt: R1,
  databaseName,
  tableName,
  status: 'anchored',
  lastSeq: index + 1,
}));

// The check rows of TC-R1-43-31 (DA is kpsi26/audit_change).
const CHECKS_31: SeedCheck[] = [
  {
    databaseName: 'prb_central',
    tableName: 'audit_event',
    checkedAt: '2026-12-17T04:00:00.000Z',
    status: 'ok',
    checkedRows: 5,
    lastSeq: 5,
    firstCheckedSeq: 1,
  },
  {
    databaseName: 'prb_drive_kpsi26',
    tableName: 'audit_change',
    checkedAt: '2026-12-17T04:00:00.000Z',
    status: 'ok',
    checkedRows: 81,
    lastSeq: 170,
    firstCheckedSeq: 90,
  },
  {
    databaseName: 'prb_drive_wbpc26',
    tableName: 'audit_event',
    checkedAt: '2026-12-17T04:00:00.000Z',
    status: 'ok',
    checkedRows: 2,
    lastSeq: 2,
    firstCheckedSeq: null,
  },
];

test.afterEach(async ({ world }) => {
  await auditWorld(world).reset();
});

test('TC-R1-65-26 the chain page shows the last anchor time', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await audit.seedRuns(RUN_R1);
  // A ready drive with no run row (wbn26 of the test-case file).
  await audit.readyDrive('kpc26');
  await control.clock(CLOCK);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await world.seed('SA1');
  await signInInBrowser(page, world, 'SA1');

  await page.goto('/audit-log/chains');
  const { head, rows } = await tableTexts(tableOf(page, 'Audit chains'));
  expect(head[2]).toBe('Last anchor');
  expect(rows.map((row) => [row[0], row[1], row[2]])).toEqual([
    ['Central', 'audit_event', R1_IST],
    ['Central', 'audit_change', R1_IST],
    ['kpc26', 'audit_event', 'Not recorded'],
    ['kpc26', 'audit_change', 'Not recorded'],
    ['kpsi26', 'audit_event', R1_IST],
    ['kpsi26', 'audit_change', R1_IST],
    ['wbpc26', 'audit_event', R1_IST],
    ['wbpc26', 'audit_change', R1_IST],
  ]);
  await expect(page.locator('main').getByText('Late: no anchor')).toHaveCount(0);
  await expectNoAxeViolations(page);
  expect(errors).toEqual([]);
});

test('TC-R1-65-21 (console) a staff member without audit.read gets the 403 page', async ({
  page,
  world,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await audit.seedRuns(RUN_R1);
  await control.clock(CLOCK);
  await world.seed('PU1');
  await signInInBrowser(page, world, 'PU1');
  const answer = await page.goto('/audit-log/chains');
  expect(answer?.status()).toBe(403);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
  const body = await page.locator('body').innerText();
  expect(body).not.toContain('10:05:00');
  expect(body).not.toContain('audit_event');
});

test('TC-R1-43-32 the chain page shows the rows that were not checked', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await audit.seedChecks(CHECKS_31);
  await control.clock(CLOCK);
  await world.seed('PA1');
  await signInInBrowser(page, world, 'PA1');
  await page.goto('/audit-log/chains');
  const { rows } = await tableTexts(tableOf(page, 'Audit chains'));
  const marked = rows.filter((row) => row.join(' ').includes(NOT_CHECKED));
  expect(marked.map((row) => [row[0], row[1]])).toEqual([['kpsi26', 'audit_change']]);
  await expect(page.locator('main').getByText(NOT_CHECKED)).toHaveCount(1);

  await page.context().clearCookies();
  await world.seed('PU1');
  await signInInBrowser(page, world, 'PU1');
  const answer = await page.goto('/audit-log/chains');
  expect(answer?.status()).toBe(403);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
  const body = await page.locator('body').innerText();
  expect(body).not.toContain('were not checked');
  expect(body).not.toContain('audit_change');
});
