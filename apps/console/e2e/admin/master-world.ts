// The master-data helpers of the console e2e tests (R1-107 Task 8). Test support (no test). The
// console e2e services load no masters: the rows of M0 (the fixture of @prb/profile), the 120 police
// stations of P127, the profiles C1 to C4 and the 3 versions of the drive efr_test are fixed
// inserts as the superuser with no trigger and no foreign key check (guardOff). reset() removes all
// of them, so that each other test finds the 5 empty tables of the start.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import type pg from 'pg';
import { V1280 } from '../helpers';
import { guardOff } from './candidate-seed';
import { expect } from './fixtures';
import { signInInBrowser } from './pages';
import { E2E_ORIGIN, UA } from './ports';
import type { Row, SeedName, World } from './world';

interface FileRow {
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
  districtCode?: string;
  subdivisionCode?: string;
  commissionerateCode?: string | null;
}
type ListName = 'states' | 'commissionerates' | 'districts' | 'subdivisions' | 'policeStations';

const M0 = JSON.parse(
  readFileSync(
    new URL('../../../../packages/profile/test/fixtures/masters-test.json', import.meta.url),
    'utf8',
  ),
) as Record<ListName, FileRow[]>;

const DRIVE = 'efr_test';
export const REASON = 'Order 12/2026: correction';

async function clear(c: pg.Client): Promise<void> {
  await c.query('delete from public.candidate_profile');
  await c.query('delete from public.police_station');
  await c.query('delete from public.subdivision');
  await c.query('delete from public.district');
  await c.query('delete from public.commissionerate');
  await c.query('delete from public.state');
  await c.query('delete from public.drive_config_publish where drive_code = $1', [DRIVE]);
  await c.query('delete from public.drive_config_version where drive_code = $1', [DRIVE]);
}

async function insertPoliceStation(c: pg.Client, row: FileRow): Promise<void> {
  await c.query(
    'insert into public.police_station (code, subdivision_code, commissionerate_code, name_en, name_bn, active) values ($1, $2, $3, $4, $5, $6)',
    [
      row.code,
      row.subdivisionCode,
      row.commissionerateCode ?? null,
      row.nameEn,
      row.nameBn,
      row.active,
    ],
  );
}

async function insertM0(c: pg.Client): Promise<void> {
  const own = (row: FileRow) => [row.code, row.nameEn, row.nameBn, row.active];
  for (const row of M0.states) {
    await c.query(
      'insert into public.state (code, name_en, name_bn, active) values ($1, $2, $3, $4)',
      own(row),
    );
  }
  for (const row of M0.commissionerates) {
    await c.query(
      'insert into public.commissionerate (code, name_en, name_bn, active) values ($1, $2, $3, $4)',
      own(row),
    );
  }
  for (const row of M0.districts) {
    await c.query(
      'insert into public.district (code, name_en, name_bn, active) values ($1, $2, $3, $4)',
      own(row),
    );
  }
  for (const row of M0.subdivisions) {
    await c.query(
      'insert into public.subdivision (code, name_en, name_bn, active, district_code) values ($1, $2, $3, $4, $5)',
      [...own(row), row.districtCode],
    );
  }
  for (const row of M0.policeStations) await insertPoliceStation(c, row);
}

// The state of residence and the area codes of an address in West Bengal (null: none).
interface ProfileSeed {
  residence: string | null;
  perm: string | null;
  permArea: [string, string, string] | null;
  comm: [string, string, string] | null; // null: the same as the permanent address, or none
}

// The profiles C1 to C4 of the test-case file: only the area columns (the pages show only counts).
const PROFILES: readonly ProfileSeed[] = [
  { residence: 'IN-WB', perm: 'IN-WB', permArea: ['TD1', 'TS11', 'TP111'], comm: null },
  {
    residence: null,
    perm: 'IN-WB',
    permArea: ['TD1', 'TS11', 'TP111'],
    comm: ['TD1', 'TS11', 'TP112'],
  },
  { residence: 'IN-AS', perm: 'IN-AS', permArea: null, comm: ['TD2', 'TS21', 'TP211'] },
  { residence: 'IN-DL', perm: null, permArea: null, comm: null },
];

async function insertProfile(c: pg.Client, seed: ProfileSeed): Promise<void> {
  const some = (on: boolean, value: string): string | null => (on ? value : null);
  const perm = seed.perm !== null;
  const text = perm && seed.permArea === null;
  const comm = seed.comm !== null;
  await c.query(
    `insert into public.candidate_profile (account_id, version, residence_state_code,
       perm_state_code, perm_line, perm_post_office, perm_pin_code, perm_railway_station,
       perm_district_code, perm_subdivision_code, perm_police_station_code,
       perm_district_name, perm_police_station_name, comm_same_as_perm,
       comm_state_code, comm_line, comm_post_office, comm_pin_code, comm_railway_station,
       comm_district_code, comm_subdivision_code, comm_police_station_code)
     values ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
       $19, $20, $21)`,
    [
      randomUUID(),
      seed.residence,
      seed.perm,
      some(perm, '1 Test Road'),
      some(perm, 'Test PO'),
      some(perm, '713301'),
      some(perm, 'Test Station'),
      ...(seed.permArea ?? [null, null, null]),
      some(text, 'Kamrup'),
      some(text, 'Dispur'),
      perm ? !comm : null,
      some(comm, 'IN-WB'),
      some(comm, '2 Test Road'),
      some(comm, 'Test PO'),
      some(comm, '713301'),
      some(comm, 'Test Station'),
      ...(seed.comm ?? [null, null, null]),
    ],
  );
}

// v1 (published) names TD2, TS11 and TS12; v2 (recorded only) names TS11; v3 names no area, and it
// has a label with the text TS11.
const VERSIONS: readonly unknown[] = [
  { profileAreas: [{ field: 'hill_area', districts: ['TD2'], subdivisions: ['TS11', 'TS12'] }] },
  { profileAreas: [{ field: 'hill_area', districts: [], subdivisions: ['TS11'] }] },
  { label: 'TS11' },
];

export interface MasterE2e {
  /** The 5 tables, the profiles and the versions of efr_test are empty. */
  reset(): Promise<void>;
  m0(): Promise<void>;
  /** M0 and the active police stations ZP001 to ZP120 in TS21. */
  p127(): Promise<void>;
  /** C1 to C4 and the 3 versions of efr_test. */
  use(): Promise<void>;
  policeStation(code: string): Promise<Row | undefined>;
  districts(code: string): Promise<number>;
}

export function masterWorld(): MasterE2e {
  return {
    reset: () => guardOff(clear),
    m0: () => guardOff(insertM0),
    p127: () =>
      guardOff(async (c) => {
        await insertM0(c);
        for (let n = 1; n <= 120; n += 1) {
          const number = String(n).padStart(3, '0');
          await insertPoliceStation(c, {
            code: `ZP${number}`,
            subdivisionCode: 'TS21',
            nameEn: `Sample PS ${number}`,
            nameBn: `নমুনা থানা ${number}`,
            active: true,
          });
        }
      }),
    use: () =>
      guardOff(async (c) => {
        for (const seed of PROFILES) await insertProfile(c, seed);
        for (const [index, rules] of VERSIONS.entries()) {
          await c.query(
            "insert into public.drive_config_version (drive_code, version, content, content_hash, rules_version) values ($1, $2::int, $3::text, encode(sha256(convert_to($3::text, 'UTF8')), 'hex'), $4)",
            [DRIVE, index + 1, JSON.stringify({ rules }), `${DRIVE}.v${String(index + 1)}`],
          );
        }
        await c.query(
          "insert into public.drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at) select drive_code, version, 'published', content_hash, $2::uuid, now() from public.drive_config_version where drive_code = $1 and version = 1",
          [DRIVE, randomUUID()],
        );
      }),
    policeStation: (code) =>
      guardOff(
        async (c) =>
          (await c.query<Row>('select * from public.police_station where code = $1', [code]))
            .rows[0],
      ),
    districts: (code) =>
      guardOff(async (c) => {
        const result = await c.query<{ n: number }>(
          'select count(*)::int as n from public.district where code = $1',
          [code],
        );
        return result.rows[0]?.n ?? 0;
      }),
  };
}

/** A signed-in page of the staff member in a new browser context. */
export async function staffPage(
  browser: Browser,
  world: World,
  name: SeedName,
  options: { javaScriptEnabled?: boolean } = {},
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    viewport: V1280,
    ...options,
  });
  const page = await context.newPage();
  await world.seed(name);
  // The sign-in form needs JavaScript: a context with no script gets the session through the API.
  if (options.javaScriptEnabled === false) await world.logIn(page, name);
  else await signInInBrowser(page, world, name);
  return page;
}

/** Waits until React has hydrated the submit button with the name: from then the form checks itself. */
export async function hydrated(page: Page, button: string): Promise<void> {
  const control = page.getByRole('button', { name: button, exact: true });
  await expect(control).toBeVisible();
  await expect
    .poll(() =>
      control.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith('__reactProps')),
      ),
    )
    .toBe(true);
}

/** The notice of the page after a change: it has the text and the focus. */
export async function expectNotice(page: Page, text: string): Promise<void> {
  const notice = page.getByRole('main').getByRole('status').filter({ hasText: text });
  await expect(notice).toHaveText(text);
  await expect(notice).toBeFocused();
}

/** The value of the row with the label in the list of the values of the page. */
export function valueOf(page: Page, label: string) {
  return page
    .getByRole('main')
    .locator('dl > div')
    .filter({ has: page.locator('dt').getByText(label, { exact: true }) })
    .locator('dd');
}
