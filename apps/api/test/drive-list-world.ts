// The world of the drive list tests of the candidate group (R1-13): the profile world of R1-12
// (D4 = E with the 4 drives of drives/). The 4 drives are recorded 1 time for each test file with
// recordDriveConfig of @prb/drive-config, as `drive-config record` does (planner decision P14).
// Before each test: no version above 1 and no test drive (t_*), and version 1 of each of the 4
// drives is the published version (R1-29: the list shows the published version only). A test drive
// and a version 2 are rows that the test puts in as the superuser (a seed), with the content and
// the hash of loadDriveConfigText; seedVersion also publishes the version, unless the test says
// not. It also has the values of the conventions of the test-case file.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT, readDriveFiles, recordDriveConfig } from '@prb/drive-config';
import type { CentralTables } from '@prb/drive-config/publish';
import { publishForTest } from '@prb/drive-config/test-support';
import { loadDriveConfigText } from '@prb/drives';
import type { DriveListItem, DriveListResponse, DriveRuleItem } from '@prb/eligibility';
import type { TelemetryMemory } from '@prb/telemetry';
import type { AuditWorld } from '@prb/test-world';
import type { Kysely } from 'kysely';
import type pg from 'pg';
import type request from 'supertest';
import { afterAll, expect } from 'vitest';
import { P1 as PASSWORD, T0, type ApiApp } from './account-world.js';
import { ADDR1, ADDR3, EDU3, LANG1, useProfileWorld, type ProfileWorld } from './profile-world.js';

export const DRIVES = '/candidate/v1/drives';

// The clock values of the test-case file.
export const T1 = '2024-03-10T06:30:00.000Z';
export const T2 = '2023-09-10T06:30:00.000Z';
export const T3 = '2025-01-01T06:30:00.000Z';

// The 4 drives of drives/ (D4).
export const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;

const CENTRAL = 'prb_central';

// The file of version 1 of a drive of drives/.
export function driveFile(code: string): string {
  return join(DEFAULT_DRIVES_ROOT, code, 'v1.json');
}

// The parsed file of version 1 of a drive of drives/.
export async function driveJson(code: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(driveFile(code), 'utf8')) as Record<string, unknown>;
}

// The connection of prb_app on prb_central for the publish steps of a test (R1-29). It opens in
// the first test of the file and closes after the last one.
let publishConnection: Kysely<unknown> | undefined;
let storeConnection: Kysely<CentralTables> | undefined;

// For the seeds of publishForTest.
export function publishDb(): Kysely<unknown> {
  if (publishConnection === undefined) throw new Error('the drive list world did not start');
  return publishConnection;
}

// The login prb_admin of the admin group, for the steps of the publish store.
export function storeDb(): Kysely<CentralTables> {
  if (storeConnection === undefined) throw new Error('the drive list world did not start');
  return storeConnection;
}

// Registers the hooks of the test file (see useProfileWorld). beforeTest (R1-14) runs after the
// reset of the drive list world, before the watermark of the audit helpers.
export function useDriveListWorld(
  options: {
    beforeTest?: (pg: AuditWorld) => Promise<void>;
    // R1-15: the memory of the spans of the apps (see useAccountWorld).
    telemetry?: { memory: TelemetryMemory };
    // R1-15: a second Redis for the queues (see useAccountWorld).
    queueRedis?: 'own' | 'same';
  } = {},
): () => ProfileWorld {
  let recorded = false;
  afterAll(async () => {
    await publishConnection?.destroy();
    await storeConnection?.destroy();
    publishConnection = undefined;
    storeConnection = undefined;
  });
  return useProfileWorld({
    ...(options.telemetry === undefined ? {} : { telemetry: options.telemetry }),
    ...(options.queueRedis === undefined ? {} : { queueRedis: options.queueRedis }),
    async beforeTest(pg) {
      publishConnection ??= openDatabase<unknown>(parseConnectionUrl(pg.appUrl), 2);
      storeConnection ??= openDatabase<CentralTables>(parseConnectionUrl(pg.adminGroupUrl), 2);
      // No trigger runs: a test reset, not a change of the portal. The dependent rows of a version
      // (re-check, publish, test set) go before the version.
      await pg.guardOff(CENTRAL, async (c) => {
        await c.query(
          "delete from public.drive_config_recheck_mark where recheck_id in (select id from public.drive_config_recheck where to_version > 1 or drive_code like 't\\_%')",
        );
        await c.query(
          "delete from public.drive_config_recheck_item where recheck_id in (select id from public.drive_config_recheck where to_version > 1 or drive_code like 't\\_%')",
        );
        await c.query(
          "delete from public.drive_config_recheck where to_version > 1 or drive_code like 't\\_%'",
        );
        await c.query(
          "delete from public.drive_config_publish where version > 1 or drive_code like 't\\_%'",
        );
        await c.query(
          "delete from public.drive_config_test_set where version > 1 or drive_code like 't\\_%'",
        );
        await c.query(
          "delete from public.drive_config_version where version > 1 or drive_code like 't\\_%'",
        );
        await c.query("delete from public.drive_database where drive_code like 't\\_%'");
        // Version 1 of each drive is the published version again.
        await c.query(
          "update public.drive_config_publish set state = 'published', superseded_at = null where version = 1",
        );
      });
      if (!recorded) await record(pg);
      recorded = true;
      if (options.beforeTest !== undefined) await options.beforeTest(pg);
    },
  });
}

// Records version 1 of each drive of D4 as `drive-config record` does, and publishes it (R1-29).
async function record(pg: AuditWorld): Promise<void> {
  for (const code of DRIVE_CODES) {
    const files = await readDriveFiles(driveFile(code), DEFAULT_DRIVES_ROOT);
    if (!files.ok) throw new Error(`no files for ${code}: ${files.code}`);
    const result = await recordDriveConfig({
      files: files.files,
      actor: 'staff-0001',
      reason: 'R1-13 test seed',
      url: pg.migratorUrl,
    });
    if (!result.ok) throw new Error(`record ${code}: ${result.code}`);
    await publishForTest(publishDb(), { driveCode: code, version: 1 });
  }
}

// Sets the service clock to the time of the ISO text. After each change, log in again.
export function setClock(w: ProfileWorld, iso: string): void {
  w.at((Date.parse(iso) - T0) / 1000);
}

export interface Cand {
  id: string;
  cookie: string;
  mobile: string;
  email: string;
  password: string;
}

let candidates = 0;

// A new account with no profile row (a new mobile number and e-mail address for each call), and
// its login.
export async function bare(w: ProfileWorld, c: ApiApp, dob: string): Promise<Cand> {
  candidates += 1;
  const n = String(candidates).padStart(4, '0');
  const mobile = `987651${n}`;
  const email = `cand${n}@example.test`;
  const account = await w.seedAccount({
    name: 'ANANYA MONDAL',
    dateOfBirth: dob,
    mobile,
    email,
    password: PASSWORD,
  });
  const cookie = await w.login(c, mobile, PASSWORD);
  return { id: account.id, cookie, mobile, email, password: PASSWORD };
}

// The personal section of CAND (version 0 for a new account).
export function personal(gender: string, category: string): Record<string, unknown> {
  return {
    fatherName: 'SUBRATA MONDAL',
    motherName: 'MITA MONDAL',
    gender,
    category,
    maritalStatus: 'unmarried',
    husbandName: null,
    religion: null,
    religionOther: null,
    community: null,
  };
}

// CAND(dob, gender, category, state) of the test-case file: bare, then the 4 sections of the
// profile with the R1-12 routes (versions 0 to 3).
export async function cand(
  w: ProfileWorld,
  c: ApiApp,
  values: { dob: string; gender: string; category: string; state: 'IN-WB' | 'IN-AS' },
): Promise<Cand> {
  const made = await bare(w, c, values.dob);
  const { cookie } = made;
  const permanent = values.state === 'IN-WB' ? ADDR1 : ADDR3;
  // R1-93: a profile with another state is UR. A test that needs a reserved category with another
  // state (a profile from before R1-93) saves UR, then writes the category into the row.
  const old = values.state !== 'IN-WB' && values.category !== 'UR';
  const steps: [Parameters<ProfileWorld['put']>[0], Record<string, unknown>][] = [
    ['personal', personal(values.gender, old ? 'UR' : values.category)],
    [
      'address',
      {
        permanent,
        confirmPermanentStateCode: permanent.stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      },
    ],
    ['education', { items: EDU3 }],
    ['languages', { items: LANG1 }],
  ];
  for (const [version, [section, body]] of steps.entries()) {
    const res = await w.put(section, cookie, { version, ...body });
    expect(res.status, section).toBe(200);
  }
  if (old) {
    // A test seed with no audit row: the triggers are off.
    await w.pg.guardOff('prb_central', async (client) => {
      await client.query('set session_replication_role = replica');
      await client.query(
        "update public.candidate_profile set category = $1, obc_community = case when $1 = 'OBC' then 'kurmi' end where account_id = $2",
        [values.category, made.id],
      );
    });
  }
  return made;
}

// The answer of GET DRIVES.
export function list(c: ApiApp, cookie: string | undefined): Promise<request.Response> {
  return c.send('get', DRIVES, cookie === undefined ? {} : { cookie });
}

// The item of a drive; fails the test when the answer has none.
export function itemOf(res: request.Response, driveCode: string): DriveListItem {
  const item = (res.body as DriveListResponse).drives.find(
    (entry) => entry.driveCode === driveCode,
  );
  if (item === undefined) throw new Error(`no item ${driveCode} in ${res.text}`);
  return item;
}

// The drive codes of an answer, in their order.
export function codesOf(res: request.Response): string[] {
  return (res.body as DriveListResponse).drives.map((item) => item.driveCode);
}

// The rule row of an item; fails the test when the item has none.
export function ruleOf(item: DriveListItem, ruleId: string): DriveRuleItem {
  const rule = item.eligibility.rules.find((entry) => entry.ruleId === ruleId);
  if (rule === undefined) throw new Error(`no rule ${ruleId} in ${item.driveCode}`);
  return rule;
}

// The row count of each table of each database prb_* (prb_central and each drive database), as
// the superuser. The audit tables are tables of each database.
async function rowCounts(w: ProfileWorld): Promise<Record<string, number>> {
  const names = await w.central(async (c) => {
    const result = await c.query<{ datname: string }>(
      "select datname from pg_database where datname like 'prb\\_%' order by datname",
    );
    return result.rows.map((row) => row.datname);
  });
  const counts: Record<string, number> = {};
  for (const name of names) {
    const client: pg.Client = await w.pg.admin(name);
    try {
      // 1 fixed statement: the count of each table through query_to_xml (no SQL text is made in
      // the test).
      const result = await client.query<{ table_name: string; n: number }>(
        "select table_name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', table_name), false, true, '')))[1]::text::int as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name",
      );
      for (const row of result.rows) counts[`${name}.${row.table_name}`] = row.n;
    } finally {
      await client.end();
    }
  }
  return counts;
}

// "No change": the row counts of each table of prb_central and of each database prb_drive_*
// (with audit_event and audit_change of each database) are the same before and after fn.
export async function expectNothingWritten(
  w: ProfileWorld,
  fn: () => Promise<void>,
): Promise<void> {
  const before = await rowCounts(w);
  expect(Object.keys(before)).toContain('prb_central.audit_event');
  expect(Object.keys(before)).toContain('prb_drive_wbp_cons_2024.audit_change');
  await fn();
  expect(await rowCounts(w)).toStrictEqual(before);
}

// A version of a test drive, or a new version of a drive of D4: the file of wbp_cons_2024 v1 with
// the code, the version and the rules version, changed by edit. As the superuser with no trigger:
// the drive_database row when the drive has none, and the version row with the canonical text and
// its hash.
export async function seedVersion(
  w: ProfileWorld,
  options: {
    code: string;
    version: number;
    state?: 'creating' | 'ready' | 'failed';
    /** `false`: the version is only recorded, not published. Default: it is published. */
    publish?: boolean;
    edit?: (config: Record<string, unknown>) => void;
  },
): Promise<void> {
  const { code, version } = options;
  const config = await driveJson('wbp_cons_2024');
  config.driveCode = code;
  config.version = version;
  const rules = config.rules as Record<string, unknown>;
  rules.version = `${code}.v${String(version)}`;
  options.edit?.(config);
  const loaded = loadDriveConfigText(JSON.stringify(config));
  if (!loaded.ok) throw new Error(`seed ${code}: ${JSON.stringify(loaded.errors)}`);
  await w.pg.guardOff(CENTRAL, async (c) => {
    await c.query(
      "insert into public.drive_database (drive_code, host, port, database_name, state) values ($1, 'localhost', 5432, $2, $3) on conflict (drive_code) do nothing",
      [code, `prb_drive_${code}`, options.state ?? 'ready'],
    );
    await c.query(
      'insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5)',
      [code, version, loaded.contentHash, loaded.canonicalText, `${code}.v${String(version)}`],
    );
  });
  if (options.publish !== false) await publishForTest(publishDb(), { driveCode: code, version });
}
