// The world of the API tests of the configuration publish (R1-29): the staff world of R1-07 with no
// drive of state A, and the values of the section "Shared values" of the test-case file (`G`). For
// each test file: the 4 drives of drives/ are recorded with the migration login (as the command
// `drive-config record` does), with the versions 2 (`corrigendum()`) and 3 (`thirdVersion()`) of
// kp_cons_2024, and the test drives t_empty (ready, no version), t_creating and t_failed (version
// 1) are rows that the superuser puts in. Before each test: no publish row and no re-check row, no
// draft row, no request and no alert (R1-108), no version above the versions of `G`, the fake port
// with `APPS`, the accounts of the test-case file, and the admin group M with the fake port.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import {
  DEFAULT_DRIVES_ROOT,
  readDriveFiles,
  recordDriveConfig,
  type DriveFileSet,
} from '@prb/drive-config';
import type { CentralTables } from '@prb/drive-config/publish';
import {
  CODE,
  corrigendum,
  editedVersionFiles,
  fakeApplicationSource,
  recheckTestApplications,
  thirdVersion,
  type FakeApplicationSource,
  type JsonObject,
  type TreeDrive,
} from '@prb/drive-config/test-support';
import { canonicalText, encodeUtf8, loadDriveConfigText, sha256Hex, type Json } from '@prb/drives';
import { testPassword } from '@prb/testing';
import type { Kysely } from 'kysely';
import type request from 'supertest';
import { afterAll, beforeEach, expect } from 'vitest';
import { applicationSourceModule } from '../src/drive-publish/application-source.js';
import {
  SEEDS,
  useStaffWorld,
  type ApiApp,
  type Row,
  type Seeded,
  type SendOptions,
  type StaffAccountSeed,
  type StaffWorld,
} from './staff-world.js';

const CENTRAL = 'prb_central';

// The routes of the configuration publish.
export const DRIVES = '/admin/v1/drives';
export const versionsOf = (code: string): string => `${DRIVES}/${code}/versions`;
export const versionOf = (code: string, version: number | string): string =>
  `${versionsOf(code)}/${String(version)}`;
export const compareOf = (code: string, query: string): string =>
  `${DRIVES}/${code}/compare?${query}`;

// The 4 drives of drives/, and the test drives of `G` (rows of the superuser).
export const COMMITTED = ['kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024', 'wbp_si_2024'] as const;
const TEST_DRIVES = [
  { code: 't_empty', state: 'ready', recorded: false },
  { code: 't_creating', state: 'creating', recorded: true },
  { code: 't_failed', state: 'failed', recorded: true },
] as const;
const TEST_CODES: readonly string[] = TEST_DRIVES.map((drive) => drive.code);
// The highest version of `G` for each drive: kp_cons_2024 has 3, the other drives 1.
const BASE_HIGHEST = 3;
// The highest version of a drive in `G`.
function highestOf(code: string): number {
  return code === CODE ? BASE_HIGHEST : 1;
}
// The actor and the reason of each record of the world.
const RECORD_ACTOR = 'staff-0001';
const RECORD_REASON = 'R1-29 test seed';

export type PublishName = 'SA1' | 'SA2' | 'SA3' | 'PA1' | 'PA3' | 'PU1' | 'VO1' | 'SN' | 'SM';
export const PUBLISH_NAMES: readonly PublishName[] = [
  'SA1',
  'SA2',
  'SA3',
  'PA1',
  'PA3',
  'PU1',
  'VO1',
  'SN',
  'SM',
];

// The accounts of the section "Shared values" of the test-case file.
const PUBLISH_SEEDS: Record<PublishName, StaffAccountSeed> = {
  SA1: SEEDS.SA1,
  SA2: SEEDS.SA2,
  SA3: {
    email: 'sa3@prb.example.test',
    name: 'সৌরভ পাল',
    role: 'super_admin',
    password: testPassword('staff'),
    enrolled: true,
    grants: [],
  },
  PA1: { ...SEEDS.PA1, name: 'ANITA ROY' },
  PA3: {
    email: 'pa3@prb.example.test',
    name: 'MOUSUMI SEN',
    role: 'prb_admin',
    password: testPassword('staff'),
    enrolled: true,
    grants: [],
  },
  PU1: { ...SEEDS.PU1, grants: [{ code: 'helpdesk.search', driveCode: CODE }] },
  VO1: { ...SEEDS.VO1, grants: [{ code: 'esahaj.kiosk', driveCode: CODE }] },
  SN: {
    email: 'sn@prb.example.test',
    name: 'SUMAN NATH',
    role: 'super_admin',
    password: testPassword('staff'),
    enrolled: false,
    grants: [],
  },
  SM: {
    email: 'sm@prb.example.test',
    name: 'SAMIR MITRA',
    role: 'super_admin',
    password: testPassword('staff'),
    enrolled: true,
    grants: [],
    mustChange: true,
  },
};

// The rows of the 10 tables of "Nothing changed" (each row as a text) and the audit counts.
export interface PublishSnapshot {
  tables: Record<string, string[]>;
  audit: { event: number; change: number };
}

export interface PublishWorld extends StaffWorld {
  M: ApiApp; // the admin group with the fake port
  fake: FakeApplicationSource;
  account(name: PublishName): Seeded;
  // The Cookie header text of the account: a login (SN: only the pending cookie of step 1; VO1: a
  // session of the session store, because the login refuses a vle_operator). 1 login for each test.
  cookie(name: PublishName): Promise<string>;
  // A request to M with the cookie of the account (null: no cookie).
  send(
    name: PublishName | null,
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    options?: SendOptions,
  ): Promise<request.Response>;
  // The steps of `P(code, n)` through the routes 5 to 8 with the session of the account (the
  // approval with the stored hash of the version). An answer other than 200 fails the test. The
  // publish of a corrigendum (a version after a published version) makes the re-check list with
  // the fake port (state awaiting_recheck).
  prepareAs(name: PublishName, code: string, version: number): Promise<void>;
  approveAs(name: PublishName, code: string, version: number): Promise<void>;
  publishAs(name: PublishName, code: string, version: number): Promise<void>;
  // Route 13 (R1-56): the withdraw of a version with the reason, with the session of the account.
  // Gives the answer (the race tests need the refused answers too).
  withdrawAs(
    name: PublishName,
    version: number,
    reason: string,
    code?: string,
  ): Promise<request.Response>;
  // `SA1` prepares version n, `SA2` approves it, `SA1` publishes it.
  P(code: string, version: number): Promise<void>;
  g1(): Promise<void>; // G1 of the test-case file
  g2(): Promise<void>; // G2: G1, and kp_cons_2024 version 2 prepared and approved
  g3(): Promise<void>; // G3: G2, and version 2 published (awaiting_recheck)
  // The column content_hash of the version row, read as the superuser.
  hashOf(code: string, version: number): Promise<string>;
  // Records a version of a drive of drives/: its v1 files with the version set and the edit.
  recordEdited(code: string, version: number, edit: (config: JsonObject) => void): Promise<void>;
  // As the superuser, puts in a version row with the canonical text of the object and its hash, and
  // rules_version `<code>.v<version>` (R1-11). The object is not loaded: the test can give a text
  // that the loader refuses. The next reset removes the row (a version above 1 of a drive other
  // than kp_cons_2024).
  putVersion(code: string, version: number, config: JsonObject): Promise<void>;
  // Puts other files in place of a recorded version of `G` (for GA), and records the higher versions
  // of `G` again after it. The next reset records the versions of `G` again.
  replaceVersion(code: string, version: number, files: DriveFileSet): Promise<void>;
  publishRows(): Promise<Row[]>; // the rows of the publish table, read as the superuser
  appDb(): Kysely<CentralTables>; // prb_central as prb_app (for listReadyDrives)
  // As the superuser, 1 character of the content of a version changes (as TC-R1-13-06: the trigger
  // off, the hash check removed). The hash check comes back at once as NOT VALID, so it checks the
  // new rows. The next reset puts the content back and validates the check again.
  changeContent(code: string, version: number): Promise<void>;
  // A ready test drive (a code `t_...` that is not in `G`) with version 1: the content of
  // kp_cons_2024 v1 with the code changed. record true: the migration login records it (with the
  // test candidate file of kp_cons_2024 v1 for the code). record false: the superuser puts in the
  // rows, with no test candidate file. The next reset removes the drive and its rows.
  addTestDrive(code: string, options: { record: boolean }): Promise<void>;
  // Puts another test candidate file in place of the stored file of a version, with no trigger.
  replaceTestSet(code: string, version: number, candidates: string): Promise<void>;
  snapshot(): Promise<PublishSnapshot>;
  // "Nothing changed": the 10 tables are byte-equal to the snapshot and the audit counts are the
  // same. The port has no function that writes.
  nothingChanged(before: PublishSnapshot): Promise<void>;
  // The PostgreSQL server log. The first call sets log_statement = 'all' for the server.
  statementLog(): Promise<string>;
  // The reset of the world before each test (see the head of this file).
  reset(): Promise<void>;
}

// The edit of a test version of @prb/drive-config/test-support.
function editOf(drive: TreeDrive): (config: JsonObject) => void {
  const { edit } = drive;
  if (edit === undefined) throw new Error('the test version has no edit');
  return edit;
}

// The files of a version of `G`.
async function baseFiles(code: string, version: number): Promise<DriveFileSet> {
  if (version === 1) {
    const files = await readDriveFiles(
      join(DEFAULT_DRIVES_ROOT, code, 'v1.json'),
      DEFAULT_DRIVES_ROOT,
    );
    if (!files.ok) throw new Error(`no files for ${code}: ${files.code}`);
    return files.files;
  }
  if (code !== CODE || version > BASE_HIGHEST) throw new Error(`no version ${String(version)}`);
  const drive = version === 2 ? corrigendum() : thirdVersion();
  return editedVersionFiles({
    root: DEFAULT_DRIVES_ROOT,
    driveCode: code,
    version,
    edit: editOf(drive),
  });
}

// The version 1 of a test drive: the file of kp_cons_2024 v1 with the code and the rules version
// of the drive, as the canonical text and its hash.
async function testVersion(code: string): Promise<{ hash: string; text: string }> {
  const config = JSON.parse(
    await readFile(join(DEFAULT_DRIVES_ROOT, CODE, 'v1.json'), 'utf8'),
  ) as JsonObject;
  config.driveCode = code;
  (config.rules as JsonObject).version = `${code}.v1`;
  const loaded = loadDriveConfigText(JSON.stringify(config));
  if (!loaded.ok) throw new Error(`test version ${code}: ${JSON.stringify(loaded.errors)}`);
  return { hash: loaded.contentHash, text: loaded.canonicalText };
}

// The files of version 1 of a test drive: the files of kp_cons_2024 v1 with the code and the rules
// version of the drive.
async function testFiles(code: string): Promise<DriveFileSet> {
  const folder = join(DEFAULT_DRIVES_ROOT, CODE);
  const config = JSON.parse(await readFile(join(folder, 'v1.json'), 'utf8')) as JsonObject;
  config.driveCode = code;
  (config.rules as JsonObject).version = `${code}.v1`;
  const candidates = JSON.parse(
    await readFile(join(folder, 'v1.candidates.json'), 'utf8'),
  ) as JsonObject;
  candidates.driveCode = code;
  const bytes = (value: unknown): Uint8Array =>
    new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
  const points = await readFile(join(DEFAULT_DRIVES_ROOT, 'open-points.json')).catch(() => null);
  return {
    configPath: join(DEFAULT_DRIVES_ROOT, code, 'v1.json'),
    config: bytes(config),
    candidates: bytes(candidates),
    openPoints: points === null ? null : new Uint8Array(points),
  };
}

// The log_statement setting is server-wide: it stays on for the test file.
let statementLogOn = false;

// Registers the hooks of the test file (on the hooks of useStaffWorld).
export function usePublishWorld(): () => PublishWorld {
  const staff = useStaffWorld({ drives: [] });
  const fake = fakeApplicationSource({ [CODE]: recheckTestApplications() });
  let recorded = false;
  let store: Kysely<CentralTables> | undefined;
  // The versions of `G` that replaceVersion changed.
  const replaced: { code: string; version: number }[] = [];
  // The versions whose content changeContent changed, with the content before the change.
  const changed: { code: string; version: number; content: string }[] = [];
  let world: PublishWorld | undefined;

  afterAll(async () => {
    await store?.destroy();
  });

  beforeEach(async () => {
    const base = staff();
    store ??= openDatabase<CentralTables>(parseConnectionUrl(base.pg.appUrl), 2);
    const db = store;

    const record = async (files: DriveFileSet): Promise<void> => {
      const result = await recordDriveConfig({
        files,
        actor: RECORD_ACTOR,
        reason: RECORD_REASON,
        url: base.pg.migratorUrl,
      });
      if (!result.ok) throw new Error(`record ${files.configPath}: ${result.code}`);
    };

    // Removes the versions from `version` up of a drive and their rows, with no trigger (a test
    // reset, not a change of the portal). The record command adds only the next version.
    const removeFrom = (code: string, version: number): Promise<void> =>
      base.pg.guardOff(CENTRAL, async (c) => {
        await c.query(
          'delete from public.drive_config_recheck_mark where recheck_id in (select id from public.drive_config_recheck where drive_code = $1 and to_version >= $2)',
          [code, version],
        );
        await c.query(
          'delete from public.drive_config_recheck_item where recheck_id in (select id from public.drive_config_recheck where drive_code = $1 and to_version >= $2)',
          [code, version],
        );
        await c.query(
          'delete from public.drive_config_recheck where drive_code = $1 and to_version >= $2',
          [code, version],
        );
        await c.query(
          'delete from public.drive_config_publish where drive_code = $1 and version >= $2',
          [code, version],
        );
        await c.query(
          'delete from public.drive_config_test_set where drive_code = $1 and version >= $2',
          [code, version],
        );
        await c.query(
          'delete from public.drive_config_version where drive_code = $1 and version >= $2',
          [code, version],
        );
      });

    if (!recorded) {
      // The drives of state A of the test world are not in `G`.
      await base.pg.guardOff(CENTRAL, (c) =>
        c.query("delete from public.drive_database where drive_code in ('drive_a', 'drive_b')"),
      );
      for (const code of COMMITTED) await record(await baseFiles(code, 1));
      for (let version = 2; version <= BASE_HIGHEST; version += 1) {
        await record(await baseFiles(CODE, version));
      }
      for (const drive of TEST_DRIVES) {
        const content = drive.recorded ? await testVersion(drive.code) : null;
        await base.pg.guardOff(CENTRAL, async (c) => {
          await c.query(
            'insert into public.drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5) on conflict (drive_code) do nothing',
            [drive.code, base.pg.host, base.pg.port, `prb_drive_${drive.code}`, drive.state],
          );
          if (content !== null) {
            await c.query(
              'insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 1, $2, $3, $4)',
              [drive.code, content.hash, content.text, `${drive.code}.v1`],
            );
          }
        });
      }
      recorded = true;
    }

    const reset = async (): Promise<void> => {
      await base.pg.guardOff(CENTRAL, async (c) => {
        await c.query('delete from public.drive_config_recheck_mark');
        await c.query('delete from public.drive_config_recheck_item');
        await c.query('delete from public.drive_config_recheck');
        await c.query('delete from public.drive_config_publish');
        await c.query('delete from public.drive_config_alert');
        await c.query('delete from public.drive_config_record_request');
        await c.query('delete from public.drive_config_draft_writer');
        await c.query('delete from public.drive_config_draft_test_set');
        await c.query('delete from public.drive_config_draft');
        // The test drives of addTestDrive.
        await c.query(
          "delete from public.drive_config_test_set where drive_code like 't\\_%' and drive_code <> all($1)",
          [TEST_CODES],
        );
        await c.query(
          "delete from public.drive_config_version where drive_code like 't\\_%' and drive_code <> all($1)",
          [TEST_CODES],
        );
        await c.query(
          "delete from public.drive_database where drive_code like 't\\_%' and drive_code <> all($1)",
          [TEST_CODES],
        );
        for (const { code, version, content } of changed) {
          await c.query(
            'update public.drive_config_version set content = $3 where drive_code = $1 and version = $2',
            [code, version, content],
          );
        }
        await c.query(
          'delete from public.drive_config_test_set where version > (case when drive_code = $1 then $2::int else 1 end)',
          [CODE, BASE_HIGHEST],
        );
        await c.query(
          'delete from public.drive_config_version where version > (case when drive_code = $1 then $2::int else 1 end)',
          [CODE, BASE_HIGHEST],
        );
      });
      for (const { code, version } of replaced.splice(0)) {
        await removeFrom(code, version);
        for (let next = version; next <= highestOf(code); next += 1) {
          await record(await baseFiles(code, next));
        }
      }
      if (changed.splice(0).length > 0) {
        await base.central((c) =>
          c.query(
            'alter table public.drive_config_version validate constraint drive_config_version_content_hash_check',
          ),
        );
      }
      fake.calls.length = 0;
      fake.rowCalls.length = 0;
      fake.markCalls.length = 0;
      fake.failNext(0);
      fake.override(null);
      for (const code of COMMITTED) fake.set(code, code === CODE ? recheckTestApplications() : []);
    };
    await reset();

    const accounts = new Map<PublishName, Seeded>();
    for (const name of PUBLISH_NAMES)
      accounts.set(name, await base.seedAccount(PUBLISH_SEEDS[name]));
    const M = await base.m({ modules: [applicationSourceModule(fake)] });
    const cookies = new Map<PublishName, string>();

    const account = (name: PublishName): Seeded => {
      const seeded = accounts.get(name);
      if (seeded === undefined) throw new Error(`no account ${name}`);
      return seeded;
    };

    const hashOf = (code: string, version: number): Promise<string> =>
      base.central(async (c) => {
        const result = await c.query<{ content_hash: string }>(
          'select content_hash from public.drive_config_version where drive_code = $1 and version = $2',
          [code, version],
        );
        const hash = result.rows[0]?.content_hash;
        if (hash === undefined) throw new Error(`no version ${code} ${String(version)}`);
        return hash;
      });

    // 1 write route with the session of the account. An answer other than 200 fails the test.
    const act = async (
      name: PublishName,
      code: string,
      version: number,
      route: 'prepare' | 'approve' | 'publish',
      body: object,
    ): Promise<void> => {
      const res = await w.send(name, 'post', `${versionOf(code, version)}/${route}`, { body });
      if (res.status !== 200) {
        throw new Error(`${route} ${code}/${String(version)}: ${String(res.status)} ${res.text}`);
      }
    };

    const w: PublishWorld = {
      ...base,
      M,
      fake,
      account,
      async cookie(name) {
        const known = cookies.get(name);
        if (known !== undefined) return known;
        const seeded = account(name);
        let made: string;
        if (name === 'VO1') {
          made = await base.sessionFor(M, seeded);
        } else if (name === 'SN') {
          const { pending } = await base.step1(M, seeded);
          if (pending === undefined) throw new Error('no pending cookie');
          made = pending;
        } else {
          made = await base.login(M, seeded);
        }
        cookies.set(name, made);
        return made;
      },
      async send(name, method, path, options = {}) {
        const cookie = name === null ? undefined : await w.cookie(name);
        return M.send(method, path, { ...options, ...(cookie === undefined ? {} : { cookie }) });
      },
      prepareAs: (name, code, version) => act(name, code, version, 'prepare', {}),
      async approveAs(name, code, version) {
        await act(name, code, version, 'approve', { contentHash: await hashOf(code, version) });
      },
      publishAs: (name, code, version) => act(name, code, version, 'publish', {}),
      withdrawAs: (name, version, reason, code = CODE) =>
        w.send(name, 'post', `${versionOf(code, version)}/withdraw`, { body: { reason } }),
      async P(code, version) {
        await w.prepareAs('SA1', code, version);
        await w.approveAs('SA2', code, version);
        await w.publishAs('SA1', code, version);
      },
      async g1() {
        await w.P('kp_si_2023', 1);
        await w.P(CODE, 1);
        await w.P('wbp_cons_2024', 1);
      },
      async g2() {
        await w.g1();
        await w.prepareAs('SA1', CODE, 2);
        await w.approveAs('SA2', CODE, 2);
      },
      async g3() {
        await w.g2();
        await w.publishAs('SA1', CODE, 2);
      },
      hashOf,
      async recordEdited(code, version, edit) {
        await record(
          editedVersionFiles({ root: DEFAULT_DRIVES_ROOT, driveCode: code, version, edit }),
        );
      },
      async putVersion(code, version, config) {
        const text = canonicalText(config as unknown as Json);
        const hash = sha256Hex(encodeUtf8(text));
        await base.pg.guardOff(CENTRAL, (c) =>
          c.query(
            'insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5)',
            [code, version, hash, text, `${code}.v${String(version)}`],
          ),
        );
      },
      async replaceVersion(code, version, files) {
        await removeFrom(code, version);
        replaced.push({ code, version });
        await record(files);
        for (let next = version + 1; next <= highestOf(code); next += 1) {
          await record(await baseFiles(code, next));
        }
      },
      publishRows: () =>
        base.central(async (c) => {
          const result = await c.query<Row>(
            'select * from public.drive_config_publish order by drive_code, version',
          );
          return result.rows;
        }),
      appDb: () => db,
      async changeContent(code, version) {
        await base.central(async (c) => {
          // 1 transaction: a failed statement rolls back the whole change, so the hash check and
          // the trigger cannot stay off.
          await c.query('begin');
          try {
            const before = await c.query<{ content: string }>(
              'select content from public.drive_config_version where drive_code = $1 and version = $2',
              [code, version],
            );
            const content = before.rows[0]?.content;
            if (content === undefined) throw new Error(`no version ${code} ${String(version)}`);
            await c.query(
              'alter table public.drive_config_version disable trigger drive_config_version_insert_only',
            );
            await c.query(
              'alter table public.drive_config_version drop constraint drive_config_version_content_hash_check',
            );
            await c.query(
              "update public.drive_config_version set content = overlay(content placing 'X' from 3 for 1) where drive_code = $1 and version = $2",
              [code, version],
            );
            await c.query(
              "alter table public.drive_config_version add constraint drive_config_version_content_hash_check check (content_hash ~ '^[0-9a-f]{64}$' and content_hash = encode(sha256(convert_to(content, 'UTF8')), 'hex')) not valid",
            );
            await c.query(
              'alter table public.drive_config_version enable trigger drive_config_version_insert_only',
            );
            await c.query('commit');
            changed.push({ code, version, content });
          } catch (error) {
            await c.query('rollback');
            throw error;
          }
        });
      },
      async addTestDrive(code, options) {
        if (!/^t_/.test(code) || TEST_CODES.includes(code))
          throw new Error(`not a new test drive: ${code}`);
        const content = options.record ? null : await testVersion(code);
        await base.pg.guardOff(CENTRAL, async (c) => {
          await c.query(
            "insert into public.drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, 'ready')",
            [code, base.pg.host, base.pg.port, `prb_drive_${code}`],
          );
          if (content !== null) {
            await c.query(
              'insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 1, $2, $3, $4)',
              [code, content.hash, content.text, `${code}.v1`],
            );
          }
        });
        if (options.record) await record(await testFiles(code));
      },
      replaceTestSet: (code, version, candidates) =>
        base.pg.guardOff(CENTRAL, async (c) => {
          const result = await c.query(
            'update public.drive_config_test_set set candidates = $3 where drive_code = $1 and version = $2',
            [code, version, candidates],
          );
          if (result.rowCount !== 1) throw new Error(`no test set ${code} ${String(version)}`);
        }),
      async snapshot() {
        const tables = await base.central(async (c) => {
          type Text = { row: string };
          const texts = (result: { rows: Text[] }): string[] => result.rows.map((row) => row.row);
          return {
            drive_config_alert: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_alert t order by 1',
              ),
            ),
            drive_config_draft: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_draft t order by 1',
              ),
            ),
            drive_config_draft_test_set: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_draft_test_set t order by 1',
              ),
            ),
            drive_config_draft_writer: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_draft_writer t order by 1',
              ),
            ),
            drive_config_publish: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_publish t order by 1',
              ),
            ),
            drive_config_record_request: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_record_request t order by 1',
              ),
            ),
            drive_config_recheck: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_recheck t order by 1',
              ),
            ),
            drive_config_recheck_item: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_recheck_item t order by 1',
              ),
            ),
            drive_config_recheck_mark: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_recheck_mark t order by 1',
              ),
            ),
            drive_config_version: texts(
              await c.query<Text>(
                'select t::text as row from public.drive_config_version t order by 1',
              ),
            ),
          };
        });
        return { tables, audit: await base.auditCounts() };
      },
      async nothingChanged(before) {
        expect(await w.snapshot()).toStrictEqual(before);
      },
      async statementLog() {
        if (!statementLogOn) {
          await base.central(async (c) => {
            await c.query("alter system set log_statement = 'all'");
            await c.query('select pg_reload_conf()');
          });
          // A new session reads the setting after the server read the file again. After 5 s with
          // no setting, the test fails (a log with no statement would prove nothing).
          let value: string | undefined;
          for (let tries = 0; tries < 50 && value !== 'all'; tries += 1) {
            if (tries > 0) await new Promise((resolve) => setTimeout(resolve, 100));
            value = await base.central(
              async (c) =>
                (await c.query<{ log_statement: string }>('show log_statement')).rows[0]
                  ?.log_statement,
            );
          }
          if (value !== 'all') throw new Error('log_statement is not on');
          statementLogOn = true;
        }
        return base.pg.serverLog();
      },
      reset,
    };
    world = w;
  });

  return () => {
    if (world === undefined) throw new Error('the publish world runs only in a test');
    return world;
  };
}
