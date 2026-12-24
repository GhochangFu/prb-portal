// The test world of the masters loader: 1 PostgreSQL server with all files (state A of
// @prb/test-world), a pool for prb_migrator, prb_app and prb_admin on prb_central, and the helper
// run(args), which calls the CLI function with a recorder for stdout and stderr, and the helper
// seedAccount(), which adds a candidate account for the tests of the profile row.
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword, insertAccount } from '@prb/accounts';
import { openDatabase, parseConnectionUrl, withAudit, withAuditContext } from '@prb/audit';
import { startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import type { Kysely, Transaction } from 'kysely';
import { runProfileCli } from '../src/run-cli.js';

export const CENTRAL = 'prb_central';

export interface MasterFileRow {
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
  districtCode?: string;
  subdivisionCode?: string;
  commissionerateCode?: string | null;
}

export interface MasterFile {
  states: MasterFileRow[];
  commissionerates: MasterFileRow[];
  districts: MasterFileRow[];
  subdivisions: MasterFileRow[];
  policeStations: MasterFileRow[];
}

// 1 row of a master table, in the same form for the file and for the database.
export interface MasterRow {
  table: 'state' | 'commissionerate' | 'district' | 'subdivision' | 'police_station';
  code: string;
  parent: string | null;
  commissionerate: string | null;
  nameEn: string;
  nameBn: string;
  active: boolean;
}

export interface RunResult {
  code: number;
  out: string[];
  err: string[];
}

export interface AuditCount {
  event: number;
  change: number;
}

// The master rows, their times and the numbers of audit rows: equal before and after means "no
// write".
export interface MastersState {
  rows: MasterRow[];
  updatedAt: Record<string, string>;
  counts: AuditCount;
}

// The super admin of the console changes (R1-107).
export const STAFF_ACTOR = {
  actorId: '0f6f3a52-6a55-4a8e-9a51-1f0f7a2b9c01',
  actorRole: 'super_admin',
  ip: '203.0.113.9',
  device: null,
  reason: 'R1-107 test change',
  requestId: '7c2f8f0e-2a53-4b0f-8d68-0a5a4c1d9e02',
} as const;

// P127 of R1-107: a file with 120 more active police stations, ZP001 to ZP120, in TS21.
export function withP127(file: MasterFile): MasterFile {
  for (let n = 1; n <= 120; n += 1) {
    const number = String(n).padStart(3, '0');
    file.policeStations.push({
      code: `ZP${number}`,
      subdivisionCode: 'TS21',
      nameEn: `Sample PS ${number}`,
      nameBn: `নমুনা থানা ${number}`,
      active: true,
    });
  }
  return file;
}

export interface MastersWorld {
  world: AuditWorld;
  migratorDb: Kysely<unknown>;
  appDb: Kysely<unknown>; // prb_app: the candidate group and the worker
  adminDb: Kysely<unknown>; // prb_admin: the admin group (the master data screens of R1-107)
  m0Text: string;
  m0(): MasterFile; // a new copy of M0 for each call
  file(content: MasterFile | string): Promise<string>; // the path of a new file
  run(args: readonly string[], url?: string): Promise<RunResult>;
  load(content: MasterFile | string, reason?: string): Promise<RunResult>;
  reset(): Promise<void>; // no profile row and empty master tables
  seedAccount(): Promise<string>; // the ID of a new candidate account
  seed(): Promise<void>; // reset, then M0 with the loader (the state after TC-R1-12-13)
  rows(): Promise<MasterRow[]>;
  updatedAt(): Promise<Record<string, string>>;
  counts(): Promise<AuditCount>;
  state(): Promise<MastersState>;
  // 1 transaction of prb_admin with the actor context of STAFF_ACTOR and no audit_event row.
  asAdmin<T>(fn: (trx: Transaction<unknown>) => Promise<T>): Promise<T>;
  // Waits until exactly n sessions wait for the advisory lock of the masters (7266, 1).
  untilLockWaiters(n: number): Promise<void>;
  stop(): Promise<void>;
}

// The Argon2id settings of design 16.1 (the defaults of the settings).
const ARGON2 = { memoryKib: 19456, timeCost: 2, parallelism: 1 };

const FIXTURE = new URL('./fixtures/masters-test.json', import.meta.url);

// The rows of a file, sorted by table (the order of TABLES of the loader) and code.
export function fileRows(content: MasterFile): MasterRow[] {
  const top = (table: 'state' | 'commissionerate' | 'district') => (row: MasterFileRow) => ({
    table,
    parent: null,
    commissionerate: null,
    ...pick(row),
  });
  const rows: MasterRow[] = [
    ...content.states.map(top('state')),
    ...content.commissionerates.map(top('commissionerate')),
    ...content.districts.map(top('district')),
    ...content.subdivisions.map((row) => ({
      table: 'subdivision' as const,
      parent: row.districtCode ?? null,
      commissionerate: null,
      ...pick(row),
    })),
    ...content.policeStations.map((row) => ({
      table: 'police_station' as const,
      parent: row.subdivisionCode ?? null,
      commissionerate: row.commissionerateCode ?? null,
      ...pick(row),
    })),
  ];
  return sortRows(rows);
}

function pick(row: MasterFileRow): Pick<MasterRow, 'code' | 'nameEn' | 'nameBn' | 'active'> {
  return { code: row.code, nameEn: row.nameEn, nameBn: row.nameBn, active: row.active };
}

function sortRows(rows: MasterRow[]): MasterRow[] {
  const order = { state: 0, commissionerate: 1, district: 2, subdivision: 3, police_station: 4 };
  return [...rows].sort((a, b) =>
    a.table === b.table
      ? a.code < b.code
        ? -1
        : a.code > b.code
          ? 1
          : 0
      : order[a.table] - order[b.table],
  );
}

export async function startMastersWorld(): Promise<MastersWorld> {
  const world = await startAuditWorld();
  await world.stateA();
  const migratorDb = openDatabase<unknown>(parseConnectionUrl(world.migratorUrl), 4);
  const appDb = world.appDb(CENTRAL);
  const adminDb = openDatabase<unknown>(parseConnectionUrl(world.adminGroupUrl), 4);
  const dir = await mkdtemp(join(tmpdir(), 'prb-masters-'));
  const m0Text = await readFile(FIXTURE, 'utf8');
  let files = 0;
  let accounts = 0;

  const self: MastersWorld = {
    world,
    migratorDb,
    appDb,
    adminDb,
    m0Text,
    m0: () => JSON.parse(m0Text) as MasterFile,
    async file(content) {
      files += 1;
      const path = join(dir, `masters-${String(files)}.json`);
      await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content));
      return path;
    },
    async run(args, url = world.migratorUrl) {
      const result: RunResult = { code: -1, out: [], err: [] };
      result.code = await runProfileCli(
        args,
        { MIGRATION_DATABASE_URL: url },
        {
          out: (line) => result.out.push(line),
          err: (line) => result.err.push(line),
        },
      );
      return result;
    },
    async load(content, reason = 'R1-12 test') {
      const path = await self.file(content);
      return self.run(['masters', 'load', '--file', path, '--reason', reason]);
    },
    async reset() {
      // No trigger runs (session_replication_role replica): the test removes the rows of an
      // earlier test. The audit tables are not changed.
      await world.guardOff(CENTRAL, async (admin) => {
        await admin.query('delete from candidate_profile');
        await admin.query('delete from police_station');
        await admin.query('delete from subdivision');
        await admin.query('delete from district');
        await admin.query('delete from commissionerate');
        await admin.query('delete from state');
      });
    },
    async seedAccount() {
      accounts += 1;
      const n = String(accounts).padStart(4, '0');
      // A new password for each account: no password text in the repository.
      const passwordHash = await hashPassword(randomBytes(12).toString('base64url'), ARGON2);
      const account = await withAudit(
        appDb,
        { actorId: null, actorRole: 'system', action: 'test.seed', ip: null },
        (trx) =>
          insertAccount(trx, {
            name: 'ANANYA MONDAL',
            dateOfBirth: '2003-08-14',
            mobile: `987651${n}`,
            email: `profile${n}@example.test`,
            passwordHash,
            now: new Date(),
          }),
      );
      return account.id;
    },
    async seed() {
      await self.reset();
      const result = await self.load(m0Text, 'R1-12 test seed');
      if (result.code !== 0) throw new Error(`seed failed: ${result.err.join(' ')}`);
    },
    rows: () =>
      withAdmin(world, CENTRAL, async (admin) => {
        const result = await admin.query<MasterRow>(
          "select 'state' as \"table\", code, null::text as parent, null::text as commissionerate, name_en as \"nameEn\", name_bn as \"nameBn\", active from state union all select 'commissionerate', code, null, null, name_en, name_bn, active from commissionerate union all select 'district', code, null, null, name_en, name_bn, active from district union all select 'subdivision', code, district_code, null, name_en, name_bn, active from subdivision union all select 'police_station', code, subdivision_code, commissionerate_code, name_en, name_bn, active from police_station",
        );
        return sortRows(result.rows);
      }),
    updatedAt: () =>
      withAdmin(world, CENTRAL, async (admin) => {
        const result = await admin.query<{ key: string; at: string }>(
          "select 'state:' || code as key, updated_at::text as at from state union all select 'commissionerate:' || code, updated_at::text from commissionerate union all select 'district:' || code, updated_at::text from district union all select 'subdivision:' || code, updated_at::text from subdivision union all select 'police_station:' || code, updated_at::text from police_station",
        );
        return Object.fromEntries(result.rows.map((row) => [row.key, row.at]));
      }),
    counts: () =>
      withAdmin(world, CENTRAL, async (admin) => {
        const result = await admin.query<AuditCount>(
          'select (select count(*)::int from audit_event) as event, (select count(*)::int from audit_change) as change',
        );
        const row = result.rows[0];
        if (row === undefined) throw new Error('no count');
        return row;
      }),
    state: async () => ({
      rows: await self.rows(),
      updatedAt: await self.updatedAt(),
      counts: await self.counts(),
    }),
    asAdmin: (fn) =>
      withAuditContext(adminDb, STAFF_ACTOR, fn, { isolationLevel: 'read committed' }),
    untilLockWaiters: (n) =>
      withAdmin(world, CENTRAL, async (admin) => {
        const end = Date.now() + 10_000;
        for (;;) {
          const result = await admin.query<{ n: number }>(
            "select count(*)::int as n from pg_locks where locktype = 'advisory' and classid = 7266 and objid = 1 and objsubid = 2 and not granted",
          );
          if (result.rows[0]?.n === n) return;
          if (Date.now() > end) throw new Error(`not ${String(n)} sessions wait for the lock`);
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }),
    async stop() {
      await migratorDb.destroy();
      await adminDb.destroy();
      await world.stop();
      await rm(dir, { recursive: true, force: true });
    },
  };
  return self;
}
