// runDriveStatistics (design 6.4 rule 4): the drive statistics job. For each ready drive it reads
// the counts of the applications by stage, state, category, gender, district and post from the
// drive database (1 snapshot), and writes only the changed groups to drive_statistic in the
// central database, with 1 row in drive_statistic_run. Each run is audited in the central
// database. No trigger updates a counter, so a candidate never waits for the statistics.
import { withAudit } from '@prb/audit';
import { bootstrapRoles, createDriveDatabase } from '@prb/db';
import {
  APP_PASSWORD,
  CTX_C,
  F1,
  F2,
  GROUPS,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  SQL_USER_1,
  addUnreadyDrives,
  auditCounts,
  driveDb,
  insertApplications,
  sqlState,
  startSecondServer,
  withAdmin,
  withLogin,
  type AuditWorld,
  type AuditedChange,
  type SummaryApplication,
} from '@prb/test-world';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  runDriveStatistics,
  type DriveStatisticsEntry,
  type SummaryJobDeps,
} from '../src/index.js';
import {
  recordingLogger,
  signal,
  startSummaryWorld,
  type LogLine,
  type SummaryWorld,
} from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const DRIVE_B = driveDb('drive_b');
const ACTION = 'drive_statistics.calculate';
const PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];

type Group = readonly (string | null)[];

let sw: SummaryWorld;
let world: AuditWorld;

beforeAll(async () => {
  sw = await startSummaryWorld();
  world = sw.world;
});

afterAll(async () => {
  await world.stop();
});

interface Result {
  entries: DriveStatisticsEntry[];
}

interface Started {
  done: Promise<Result>;
  lines: LogLine[];
}

// A statistics run as prb_app with a recording logger. The test waits for `done`.
function start(options: Partial<SummaryJobDeps> = {}): Started {
  const log = recordingLogger();
  const done = runDriveStatistics({
    centralDatabaseUrl: world.appUrl,
    logger: log.logger,
    ...options,
  });
  return { done, lines: log.lines };
}

async function run(
  options: Partial<SummaryJobDeps> = {},
): Promise<{ result: Result; lines: LogLine[] }> {
  const started = start(options);
  const result = await started.done;
  return { result, lines: started.lines };
}

function calculated(
  drive: string,
  applications: number,
  groups: number,
  inserted: number,
  updated: number,
  deleted: number,
): DriveStatisticsEntry {
  return { drive, status: 'calculated', applications, groups, inserted, updated, deleted };
}

function zero(drive: string, status: DriveStatisticsEntry['status']): DriveStatisticsEntry {
  return { drive, status, applications: 0, groups: 0, inserted: 0, updated: 0, deleted: 0 };
}

function entryOf(result: Result, drive: string): DriveStatisticsEntry {
  const entry = result.entries.find((e) => e.drive === drive);
  if (entry === undefined) throw new Error(`no entry for ${drive}`);
  return entry;
}

function levelOf(lines: LogLine[], level: LogLine['level']): LogLine[] {
  return lines.filter((line) => line.level === level);
}

function expectNoText(values: readonly unknown[], texts: readonly string[]): void {
  const all = JSON.stringify(values);
  for (const text of texts) expect(all).not.toContain(text);
}

interface StatisticRow {
  group: Group; // stage, state, category, gender, district, post
  count: number;
}

// The rows of drive_statistic of a drive, in a fixed order of the group.
function sorted(rows: readonly StatisticRow[]): StatisticRow[] {
  const key = (row: StatisticRow): string => JSON.stringify(row.group);
  return [...rows].sort((x, y) => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0));
}

async function statisticRows(drive: string): Promise<StatisticRow[]> {
  const rows = await withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<{
      stage: string | null;
      state: string | null;
      category: string | null;
      gender: string | null;
      district: string | null;
      post: string | null;
      application_count: number;
    }>(
      'select stage, state, category, gender, district, post, application_count from drive_statistic where drive_code = $1',
      [drive],
    );
    return found.rows;
  });
  return sorted(
    rows.map((r) => ({
      group: [r.stage, r.state, r.category, r.gender, r.district, r.post],
      count: r.application_count,
    })),
  );
}

function expected(...rows: (readonly [Group, number])[]): StatisticRow[] {
  return sorted(rows.map(([group, count]) => ({ group, count })));
}

interface RunRow {
  drive_code: string;
  application_count: number;
  group_count: number;
  calculated_at: string;
}

// The rows of drive_statistic_run, in "C" order of drive_code.
function runRows(): Promise<RunRow[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<RunRow>(
      'select drive_code, application_count, group_count, calculated_at::text as calculated_at from drive_statistic_run order by drive_code collate "C"',
    );
    return found.rows;
  });
}

function runRowOf(rows: readonly RunRow[], drive: string): RunRow | undefined {
  return rows.find((r) => r.drive_code === drive);
}

interface StatisticChange {
  table_name: string;
  operation: string;
  drive_code: string;
  old_count: number | null;
  new_count: number | null;
  // UPDATE only: old_row and new_row differ only in calculated_at.
  only_time: boolean | null;
  db_user: string;
  actor_id: string | null;
  actor_role: string | null;
}

// The audit_change rows of drive_statistic and drive_statistic_run, in the order of id.
function statisticChanges(): Promise<StatisticChange[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<StatisticChange>(
      "select table_name, operation, coalesce(new_row, old_row)->>'drive_code' as drive_code, (old_row->>'application_count')::int as old_count, (new_row->>'application_count')::int as new_count, case when operation = 'UPDATE' then (old_row - 'calculated_at') = (new_row - 'calculated_at') and old_row->'calculated_at' is distinct from new_row->'calculated_at' end as only_time, db_user, actor_id, actor_role from audit_change where table_name in ('drive_statistic', 'drive_statistic_run') order by id",
    );
    return found.rows;
  });
}

// The counts of the changes by table, operation and drive.
function changeCounts(changes: readonly StatisticChange[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const c of changes) {
    const key = `${c.table_name} ${c.operation} ${c.drive_code}`;
    result[key] = (result[key] ?? 0) + 1;
  }
  return result;
}

interface EventRow {
  actor_id: string | null;
  actor_role: string;
  ip: string | null;
  object_type: string | null;
  object_id: string | null;
  new_value: unknown;
}

// The audit_event rows of the statistics in prb_central, in the order of id.
function events(): Promise<EventRow[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<EventRow>(
      'select actor_id, actor_role, ip::text as ip, object_type, object_id, new_value from audit_event where action = $1 order by id',
      [ACTION],
    );
    return found.rows;
  });
}

// The time of the database server.
function databaseNow(): Promise<string> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<{ now: string }>('select clock_timestamp()::text as now');
    return found.rows[0]?.now ?? '';
  });
}

// State B plus F1 and F2. The copy job has not run.
async function stateBF(): Promise<void> {
  await sw.stateB();
  await insertApplications(sw.change, DRIVE_A, F1);
  await insertApplications(sw.change, DRIVE_B, F2);
}

// The state after TC-R1-04-39: state B, F1, F2 and 1 statistics run.
async function after39(): Promise<void> {
  await stateBF();
  await run();
}

function application(applicationNo: string, group: Group): SummaryApplication {
  const [stage, state, caste, gender, district, post] = group;
  return {
    applicationNo,
    candidateId: `cand-${applicationNo.slice(2)}`,
    state: state ?? null,
    stage: stage ?? null,
    paymentState: null,
    caste: caste ?? null,
    gender: gender ?? null,
    district: district ?? null,
    post: post ?? null,
  };
}

function outboxCount(database: string): Promise<number> {
  return withAdmin(world, database, async (client) => {
    const found = await client.query<{ n: number }>(
      'select count(*)::int as n from summary_outbox',
    );
    return found.rows[0]?.n ?? -1;
  });
}

// The sum of application_count of the drive and application_count of its run row, read in 1
// statement.
function sums(drive: string): Promise<{ groups: number; run: number }> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<{ groups: number; run: number }>(
      'select (select coalesce(sum(application_count), 0)::int from drive_statistic where drive_code = $1) as groups, (select application_count from drive_statistic_run where drive_code = $1) as run',
      [drive],
    );
    return found.rows[0] ?? { groups: -1, run: -2 };
  });
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('runDriveStatistics', () => {
  it('TC-R1-04-39 the statistics come from the drive databases and are audited', async () => {
    await stateBF();
    expect(await sw.summaryRows()).toEqual([]);
    const before = await auditCounts(world);
    const startedAt = await databaseNow();

    const { result, lines } = await run();

    const endedAt = await databaseNow();
    expect(result).toEqual({
      entries: [calculated('drive_a', 6, 4, 4, 0, 0), calculated('drive_b', 2, 1, 1, 0, 0)],
    });
    expect(await statisticRows('drive_a')).toEqual(
      expected([GROUPS.G1, 3], [GROUPS.G2, 1], [GROUPS.G3, 1], [GROUPS.G4, 1]),
    );
    expect(await statisticRows('drive_b')).toEqual(expected([GROUPS.GB, 2]));
    const runs = await runRows();
    expect(runs.map((r) => [r.drive_code, r.application_count, r.group_count])).toEqual([
      ['drive_a', 6, 4],
      ['drive_b', 2, 1],
    ]);
    const inRun = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ n: number }>(
        'select count(*)::int as n from drive_statistic_run where calculated_at between $1::timestamptz and $2::timestamptz',
        [startedAt, endedAt],
      );
      return found.rows[0]?.n;
    });
    expect(inRun).toBe(2);

    const after = await auditCounts(world);
    expect(after[CENTRAL]).toEqual({
      event: (before[CENTRAL]?.event ?? 0) + 2,
      change: (before[CENTRAL]?.change ?? 0) + 7,
    });
    expect(after[DRIVE_A]).toEqual(before[DRIVE_A]);
    expect(after[DRIVE_B]).toEqual(before[DRIVE_B]);
    const system = { actor_id: 'drive-statistics', actor_role: 'system', ip: null };
    expect(await events()).toEqual([
      {
        ...system,
        object_type: 'drive',
        object_id: 'drive_a',
        new_value: { applications: 6, groups: 4, inserted: 4, updated: 0, deleted: 0 },
      },
      {
        ...system,
        object_type: 'drive',
        object_id: 'drive_b',
        new_value: { applications: 2, groups: 1, inserted: 1, updated: 0, deleted: 0 },
      },
    ]);
    const changes = await statisticChanges();
    expect(changeCounts(changes)).toEqual({
      'drive_statistic INSERT drive_a': 4,
      'drive_statistic INSERT drive_b': 1,
      'drive_statistic_run INSERT drive_a': 1,
      'drive_statistic_run INSERT drive_b': 1,
    });
    for (const c of changes) {
      expect(c).toMatchObject({
        db_user: 'prb_app',
        actor_id: 'drive-statistics',
        actor_role: 'system',
      });
    }
    const info = levelOf(lines, 'info');
    expect(info).toHaveLength(1);
    expect(info[0]?.fields).toMatchObject({
      event: 'drive_statistics_run',
      applications: 8,
      groups: 5,
      inserted: 5,
      updated: 0,
      deleted: 0,
      drivesSkipped: 0,
      drivesUnavailable: 0,
      drivesFailed: 0,
    });
    expect(levelOf(lines, 'error')).toEqual([]);
    expectNoText([lines, result], [APP_PASSWORD, 'postgres://', 'A-000', 'cand-000']);
  });

  it('TC-R1-04-40 a change between 2 runs', async () => {
    await after39();
    const rowsB = await statisticRows('drive_b');
    const runB = runRowOf(await runRows(), 'drive_b');
    const changesBefore = await statisticChanges();
    await sw.change(DRIVE_A, 'A-0003', async (trx) => {
      await sql`update application set state = 'submitted'
        where application_no = 'A-0003'`.execute(trx);
    });
    await insertApplications(sw.change, DRIVE_A, [
      { ...application('A-0007', GROUPS.G1), candidateId: 'cand-0008' },
    ]);
    await sw.change(DRIVE_A, 'A-0004', async (trx) => {
      await sql`update application set stage = 'scrutiny'
        where application_no = 'A-0004'`.execute(trx);
    });

    const { result } = await run();

    expect(entryOf(result, 'drive_a')).toEqual(calculated('drive_a', 7, 4, 2, 1, 2));
    expect(entryOf(result, 'drive_b')).toEqual(calculated('drive_b', 2, 1, 0, 0, 0));
    expect(await statisticRows('drive_a')).toEqual(
      expected(
        [GROUPS.G1, 4],
        [GROUPS.G4, 1],
        [['application', 'submitted', 'UR', 'F', 'Howrah', 'Constable'], 1],
        [['scrutiny', 'submitted', 'OBC-A', 'F', 'পূর্ব মেদিনীপুর', 'Lady Constable'], 1],
      ),
    );
    const added = (await statisticChanges()).slice(changesBefore.length);
    expect(changeCounts(added)).toEqual({
      'drive_statistic INSERT drive_a': 2,
      'drive_statistic UPDATE drive_a': 1,
      'drive_statistic DELETE drive_a': 2,
      'drive_statistic_run UPDATE drive_a': 1,
      'drive_statistic_run UPDATE drive_b': 1,
    });
    expect(
      added.filter((c) => c.table_name === 'drive_statistic' && c.operation === 'UPDATE'),
    ).toEqual([expect.objectContaining({ old_count: 3, new_count: 4 })]);
    expect(
      added.find((c) => c.table_name === 'drive_statistic_run' && c.drive_code === 'drive_a'),
    ).toMatchObject({ old_count: 6, new_count: 7 });
    expect(await statisticRows('drive_b')).toEqual(rowsB);
    const runA = runRowOf(await runRows(), 'drive_a');
    expect(runA).toMatchObject({ application_count: 7, group_count: 4 });
    expect(runRowOf(await runRows(), 'drive_b')).toMatchObject({
      application_count: runB?.application_count,
      group_count: runB?.group_count,
    });
    expect((await events()).at(-2)?.new_value).toEqual({
      applications: 7,
      groups: 4,
      inserted: 2,
      updated: 1,
      deleted: 2,
    });
  });

  it('TC-R1-04-41 a run with no change', async () => {
    await after39();
    const rowsA = await statisticRows('drive_a');
    const rowsB = await statisticRows('drive_b');
    const counts = await auditCounts(world);
    const changesBefore = await statisticChanges();

    const { result } = await run();

    expect(result.entries).toEqual([
      calculated('drive_a', 6, 4, 0, 0, 0),
      calculated('drive_b', 2, 1, 0, 0, 0),
    ]);
    expect(await statisticRows('drive_a')).toEqual(rowsA);
    expect(await statisticRows('drive_b')).toEqual(rowsB);
    const after = await auditCounts(world);
    expect(after[CENTRAL]).toEqual({
      event: (counts[CENTRAL]?.event ?? 0) + 2,
      change: (counts[CENTRAL]?.change ?? 0) + 2,
    });
    expect(after[DRIVE_A]).toEqual(counts[DRIVE_A]);
    expect(after[DRIVE_B]).toEqual(counts[DRIVE_B]);
    const added = (await statisticChanges()).slice(changesBefore.length);
    expect(added).toEqual([
      expect.objectContaining({
        table_name: 'drive_statistic_run',
        operation: 'UPDATE',
        drive_code: 'drive_a',
        only_time: true,
      }),
      expect.objectContaining({
        table_name: 'drive_statistic_run',
        operation: 'UPDATE',
        drive_code: 'drive_b',
        only_time: true,
      }),
    ]);
  });

  it('TC-R1-04-42 spelling variants and null are different groups', async () => {
    await sw.stateB();
    const districts = [
      'Purba Medinipur',
      'Purba Medinipur',
      'Purba Midnapore',
      'Purba  Medinipur',
      'purba medinipur',
      'পূর্ব মেদিনীপুর',
      'পূর্ব মেদিনীপুর',
      null,
    ];
    await insertApplications(
      sw.change,
      DRIVE_A,
      districts.map((district, i) =>
        application(`A-${String(101 + i)}`, [
          'application',
          'submitted',
          'SC',
          'M',
          district,
          'Constable',
        ]),
      ),
    );
    const changesBefore = await statisticChanges();

    const { result } = await run();

    expect(entryOf(result, 'drive_a')).toEqual(calculated('drive_a', 8, 6, 6, 0, 0));
    const rows = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ district: string | null; application_count: number }>(
        'select district, application_count from drive_statistic where drive_code = \'drive_a\' order by district collate "C" nulls last',
      );
      return found.rows;
    });
    const points = (text: string | null): number[] | null =>
      text === null ? null : Array.from(text).map((c) => c.codePointAt(0) ?? -1);
    expect(rows.map((r) => [points(r.district), r.application_count])).toEqual(
      (
        [
          ['Purba  Medinipur', 1],
          ['Purba Medinipur', 2],
          ['Purba Midnapore', 1],
          ['purba medinipur', 1],
          ['পূর্ব মেদিনীপুর', 2],
          [null, 1],
        ] as const
      ).map(([district, count]) => [points(district), count]),
    );
    const sum = rows.reduce((total, r) => total + r.application_count, 0);
    expect(sum).toBe(8);
    expect(runRowOf(await runRows(), 'drive_a')).toMatchObject({
      application_count: 8,
      group_count: 6,
    });
    const added = (await statisticChanges()).slice(changesBefore.length);
    expect(changeCounts(added)).toEqual({
      'drive_statistic INSERT drive_a': 6,
      'drive_statistic_run INSERT drive_a': 1,
      'drive_statistic_run INSERT drive_b': 1,
    });
  });

  it('TC-R1-162-07 an unreserved application with the answer EWS yes counts as EWS', async () => {
    await sw.stateB();
    const rows = [
      ['A-0201', 'G', '{"ews": true}'],
      ['A-0202', 'G', '{"ews": true}'],
      ['A-0203', 'G', '{"ews": false}'],
      ['A-0204', 'G', '{}'],
      ['A-0205', 'G', '{"ews": "true"}'],
      ['A-0206', 'C', '{"ews": true}'],
      ['A-0207', null, '{"ews": true}'],
    ] as const;
    for (const [no, caste, extra] of rows) {
      await sw.change(DRIVE_A, no, async (trx) => {
        await sql`insert into application (application_no, name, state, stage, caste, extra_fields)
          values (${no}, ${`Test ${no}`}, 'submitted', 'application', ${caste}, ${extra}::jsonb)`.execute(
          trx,
        );
      });
    }

    const { result } = await run();

    // Only the category UR (code G) with the answer true moves. The sum stays the same.
    expect(entryOf(result, 'drive_a')).toEqual(calculated('drive_a', 7, 4, 4, 0, 0));
    const found = await withAdmin(world, CENTRAL, async (client) => {
      const read = await client.query<{ category: string | null; application_count: number }>(
        'select category, application_count from drive_statistic where drive_code = \'drive_a\' order by category collate "C" nulls last',
      );
      return read.rows.map((r) => [r.category, r.application_count]);
    });
    expect(found).toEqual([
      ['C', 1],
      ['EWS', 2],
      ['G', 3],
      [null, 1],
    ]);
  });

  describe('TC-R1-04-43 a drive with no application; the last application of a group goes', () => {
    it('TC-R1-04-43 a drive with no application has no statistic row', async () => {
      await sw.stateB();
      const counts = await auditCounts(world);

      const { result } = await run();

      expect(result.entries).toEqual([
        calculated('drive_a', 0, 0, 0, 0, 0),
        calculated('drive_b', 0, 0, 0, 0, 0),
      ]);
      expect(await statisticRows('drive_b')).toEqual([]);
      expect(runRowOf(await runRows(), 'drive_b')).toMatchObject({
        application_count: 0,
        group_count: 0,
      });
      expect(changeCounts(await statisticChanges())).toEqual({
        'drive_statistic_run INSERT drive_a': 1,
        'drive_statistic_run INSERT drive_b': 1,
      });
      const after = await auditCounts(world);
      expect(after[CENTRAL]?.event).toBe((counts[CENTRAL]?.event ?? 0) + 2);
    });

    it('TC-R1-04-43 the last application of a group goes', async () => {
      await after39();
      // As a privileged login: prb_app has no DELETE on application (R1-04 Q6 answer
      // (2026-12-07), drive migration 0004).
      for (const applicationNo of ['B-0001', 'B-0002']) {
        await sw.privilegedChange(DRIVE_B, applicationNo, async (trx) => {
          await sql`delete from application where application_no = ${applicationNo}`.execute(trx);
        });
      }
      const changesBefore = await statisticChanges();

      const { result } = await run();

      expect(entryOf(result, 'drive_b')).toEqual(calculated('drive_b', 0, 0, 0, 0, 1));
      expect(await statisticRows('drive_b')).toEqual([]);
      expect(runRowOf(await runRows(), 'drive_b')).toMatchObject({
        application_count: 0,
        group_count: 0,
      });
      const added = (await statisticChanges()).slice(changesBefore.length);
      expect(changeCounts(added)).toEqual({
        'drive_statistic DELETE drive_b': 1,
        'drive_statistic_run UPDATE drive_a': 1,
        'drive_statistic_run UPDATE drive_b': 1,
      });
      expect(added.find((c) => c.operation === 'DELETE')).toMatchObject({ old_count: 2 });
    });
  });

  it('TC-R1-04-44 a drive server that is stopped keeps its old statistics', async () => {
    const s2 = await startSecondServer();
    try {
      await bootstrapRoles(s2.adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      });
      await sw.stateB1();
      await createDriveDatabase(
        { code: 'drive_big', host: s2.host, port: s2.port },
        { url: world.migratorUrl },
      );
      const url = new URL(s2.adminUrl);
      url.username = 'prb_app';
      url.password = APP_PASSWORD;
      url.pathname = `/${driveDb('drive_big')}`;
      const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
      pool.on('error', () => undefined);
      const big = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
      try {
        await insertApplications(
          (_database, objectId, fn) => withAudit(big, { ...CTX_C, objectId }, fn),
          driveDb('drive_big'),
          ['C-0001', 'C-0002', 'C-0003'].map((no) => application(no, GROUPS.G1)),
        );
      } finally {
        await big.destroy();
      }
      const first = await run();
      expect(entryOf(first.result, 'drive_big')).toEqual(calculated('drive_big', 3, 1, 1, 0, 0));
      const bigRows = await statisticRows('drive_big');
      expect(bigRows).toEqual(expected([GROUPS.G1, 3]));
      const t1 = runRowOf(await runRows(), 'drive_big');
      expect(t1).toMatchObject({ application_count: 3, group_count: 1 });
      const bigAudit = (): Promise<{ events: number; changes: number }> =>
        withAdmin(world, CENTRAL, async (client) => {
          const found = await client.query<{ events: number; changes: number }>(
            "select (select count(*)::int from audit_event where object_id = 'drive_big') as events, (select count(*)::int from audit_change where coalesce(new_row, old_row)->>'drive_code' = 'drive_big') as changes",
          );
          return found.rows[0] ?? { events: -1, changes: -1 };
        });
      const auditBefore = await bigAudit();
      const changesBefore = await statisticChanges();
      await s2.stop();

      const second = await run();

      expect(second.result.entries).toEqual([
        calculated('drive_a', 6, 4, 0, 0, 0),
        calculated('drive_b', 2, 1, 0, 0, 0),
        zero('drive_big', 'unavailable'),
      ]);
      expect(await statisticRows('drive_big')).toEqual(bigRows);
      expect(runRowOf(await runRows(), 'drive_big')).toEqual(t1);
      expect(await bigAudit()).toEqual(auditBefore);
      const added = (await statisticChanges()).slice(changesBefore.length);
      expect(changeCounts(added)).toEqual({
        'drive_statistic_run UPDATE drive_a': 1,
        'drive_statistic_run UPDATE drive_b': 1,
      });
      const errors = levelOf(second.lines, 'error');
      expect(errors.map((line) => line.fields)).toEqual([
        { event: 'summary_drive_unavailable', job: 'drive-statistics', drive: 'drive_big' },
      ]);
      expect(levelOf(second.lines, 'info')[0]?.fields).toMatchObject({
        event: 'drive_statistics_run',
        drivesUnavailable: 1,
      });
      // TC-R1-04-69: no secret and no URL in the lines and the result.
      expectNoText([second.lines, second.result], [APP_PASSWORD, 'postgres://']);
    } finally {
      await s2.remove();
    }
  }, 180_000);

  it('TC-R1-04-45 a drive that is not ready is skipped', async () => {
    await sw.stateB1();
    await addUnreadyDrives(world);

    const { result, lines } = await run();

    expect(result.entries).toEqual([
      calculated('drive_a', 6, 4, 4, 0, 0),
      calculated('drive_b', 2, 1, 1, 0, 0),
      zero('drive_c1', 'skipped'),
      zero('drive_f1', 'skipped'),
    ]);
    const unready = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ n: number }>(
        "select ((select count(*) from drive_statistic where drive_code in ('drive_c1', 'drive_f1')) + (select count(*) from drive_statistic_run where drive_code in ('drive_c1', 'drive_f1')))::int as n",
      );
      return found.rows[0]?.n;
    });
    expect(unready).toBe(0);
    expect(levelOf(lines, 'error')).toEqual([]);
    expect(levelOf(lines, 'info')[0]?.fields).toMatchObject({ drivesSkipped: 2 });
    expect((await events()).map((e) => e.object_id)).toEqual(['drive_a', 'drive_b']);
  });

  it('TC-R1-04-46 each run has 1 snapshot while candidates write', async () => {
    await sw.stateB();
    await insertApplications(sw.change, DRIVE_A, F1);
    const before = await auditCounts(world);
    const db = world.appDb(DRIVE_A, 20);
    const insert: AuditedChange = (_database, objectId, fn) =>
      withAudit(db, { ...CTX_C, objectId }, fn);
    const writing = Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        await pause(Math.floor(Math.random() * 501));
        const no = `A-${String(2001 + i)}`;
        await insertApplications(insert, DRIVE_A, [application(no, GROUPS.G1)]);
      }),
    );

    try {
      for (let i = 0; i < 5; i += 1) {
        const { result } = await run();
        const { groups, run: total } = await sums('drive_a');
        expect(groups).toBe(total);
        expect(entryOf(result, 'drive_a').applications).toBe(total);
      }
    } finally {
      // The writers end before the next test, also after a failure.
      await Promise.allSettled([writing]);
    }
    await writing;
    const { result } = await run();

    expect(entryOf(result, 'drive_a')).toMatchObject({ applications: 26, groups: 4 });
    expect(await sums('drive_a')).toEqual({ groups: 26, run: 26 });
    expect((await statisticRows('drive_a')).find((r) => r.group[2] === 'SC')?.count).toBe(23);
    const after = await auditCounts(world);
    expect(after[DRIVE_A]?.event).toBe((before[DRIVE_A]?.event ?? 0) + 20);
    expect(after[CENTRAL]?.event).toBe((before[CENTRAL]?.event ?? 0) + 12);
    expect(await events()).toHaveLength(12);
  }, 120_000);

  it('TC-R1-04-47 an insert does not wait for another insert, for a row lock or for the statistics run', async () => {
    await sw.stateB();
    await insertApplications(sw.change, DRIVE_A, F1);
    const before = await auditCounts(world);
    const outboxBefore = await outboxCount(DRIVE_A);

    // Session H holds the row lock of A-0001.
    const holding = signal();
    const commit = signal();
    const reading = signal();
    const gate = signal();
    const h = withAudit(world.appDb(DRIVE_A, 1), { ...CTX_C, objectId: 'A-0001' }, async (trx) => {
      await sql`update application set payment_state = 'failed'
        where application_no = 'A-0001'`.execute(trx);
      holding.release();
      await commit.promise;
    });
    // A session that ends before its signal fails the test at once.
    const early = (done: Promise<unknown>): Promise<never> =>
      done.then(() => {
        throw new Error('the session ended before its signal');
      });
    let stats: Started | undefined;
    try {
      await Promise.race([holding.promise, early(h)]);
      // The statistics run waits with its read transaction of drive_a open.
      stats = start({
        hooks: {
          async afterDriveRead({ drive }) {
            if (drive !== 'drive_a') return;
            reading.release();
            await gate.promise;
          },
        },
      });
      await Promise.race([reading.promise, early(stats.done)]);

      const clients = Array.from({ length: 50 }, () => world.appDb(DRIVE_A, 1));
      const inserts = await Promise.allSettled(
        clients.map(async (db, i) => {
          // The pool has 1 connection: the setting is for the session of the insert.
          await sql`set lock_timeout = '1s'`.execute(db);
          const no = `A-${String(3001 + i)}`;
          await insertApplications(
            (_database, objectId, fn) => withAudit(db, { ...CTX_C, objectId }, fn),
            DRIVE_A,
            [application(no, GROUPS.G1)],
          );
        }),
      );

      // No insert fails: no SQLSTATE 55P03 (lock_timeout) and no other error.
      expect(inserts.filter((r) => r.status === 'rejected')).toEqual([]);
      expect(await outboxCount(DRIVE_A)).toBe(outboxBefore + 50);
    } finally {
      commit.release();
      gate.release();
      // H and the run end before the next test, also after a failure.
      await Promise.allSettled([h, stats?.done]);
    }
    await h;
    const result = await stats.done;
    // The run read its snapshot before the 50 inserts.
    expect(entryOf(result, 'drive_a')).toEqual(calculated('drive_a', 6, 4, 4, 0, 0));
    const after = await auditCounts(world);
    expect(after[DRIVE_A]?.event).toBe((before[DRIVE_A]?.event ?? 0) + 51);
    expect(after[CENTRAL]?.event).toBe((before[CENTRAL]?.event ?? 0) + 2);
  }, 120_000);

  it('TC-R1-04-49 2 statistics runs at the same time', async () => {
    await stateBF();
    const before = await auditCounts(world);

    const [one, two] = await Promise.all([run(), run()]);

    for (const r of [one, two]) {
      expect(r.result.entries.map((e) => e.status)).toEqual(['calculated', 'calculated']);
      expect(levelOf(r.lines, 'error')).toEqual([]);
    }
    expect(await statisticRows('drive_a')).toEqual(
      expected([GROUPS.G1, 3], [GROUPS.G2, 1], [GROUPS.G3, 1], [GROUPS.G4, 1]),
    );
    expect(await statisticRows('drive_b')).toEqual(expected([GROUPS.GB, 2]));
    expect(
      (await runRows()).map((r) => [r.drive_code, r.application_count, r.group_count]),
    ).toEqual([
      ['drive_a', 6, 4],
      ['drive_b', 2, 1],
    ]);
    // 1 run of each drive inserts the groups; the other changes only calculated_at.
    expect(changeCounts(await statisticChanges())).toEqual({
      'drive_statistic INSERT drive_a': 4,
      'drive_statistic INSERT drive_b': 1,
      'drive_statistic_run INSERT drive_a': 1,
      'drive_statistic_run INSERT drive_b': 1,
      'drive_statistic_run UPDATE drive_a': 1,
      'drive_statistic_run UPDATE drive_b': 1,
    });
    const after = await auditCounts(world);
    expect(after[CENTRAL]?.event).toBe((before[CENTRAL]?.event ?? 0) + 4);
  });

  it('TC-R1-04-50 1,000,000 applications in less than 30 s', async () => {
    await sw.stateB();
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query(
        "insert into application (application_no, name, state, stage, district) select 'L-' || g, 'Load', 'submitted', 'application', 'D' || (g % 500) from generate_series(1, 1000000) g",
      );
      await admin.query('analyze application');
    });
    const before = await auditCounts(world);

    const startedAt = performance.now();
    const { result } = await run();
    const elapsed = performance.now() - startedAt;

    expect(elapsed).toBeLessThan(30_000);
    expect(entryOf(result, 'drive_a')).toEqual(calculated('drive_a', 1_000_000, 500, 500, 0, 0));
    const counts = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ rows: number; equal: number }>(
        "select count(*)::int as rows, count(*) filter (where application_count = 2000)::int as equal from drive_statistic where drive_code = 'drive_a'",
      );
      return found.rows[0];
    });
    expect(counts).toEqual({ rows: 500, equal: 500 });
    expect(runRowOf(await runRows(), 'drive_a')).toMatchObject({
      application_count: 1_000_000,
      group_count: 500,
    });
    const after = await auditCounts(world);
    expect(after[CENTRAL]).toEqual({
      event: (before[CENTRAL]?.event ?? 0) + 2,
      change: (before[CENTRAL]?.change ?? 0) + 502,
    });
  }, 300_000);

  it('TC-R1-04-07 prb_read reads the candidate summary and no other summary table', async () => {
    await sw.stateB1();
    await run();
    expect(await events()).toHaveLength(2);
    await world.sqlUser1();

    // R1-170: the summary, read only.
    await withLogin(world, SQL_USER_1, CENTRAL, async (client) => {
      await expect(client.query('select * from candidate_summary')).resolves.toBeDefined();
      expect([
        await sqlState(client.query('update candidate_summary set version = version')),
        await sqlState(client.query('delete from candidate_summary')),
      ]).toEqual(['42501', '42501']);
    });
    const central = await withLogin(world, SQL_USER_1, CENTRAL, async (client) => [
      await sqlState(client.query('select * from drive_statistic')),
      await sqlState(client.query('select * from drive_statistic_run')),
    ]);
    const drive = await withLogin(world, SQL_USER_1, DRIVE_A, async (client) => {
      const outbox = await sqlState(client.query('select * from summary_outbox'));
      const view = await client.query<{ application_no: string }>(
        'select application_no from v_application order by application_no',
      );
      return { outbox, view: view.rows.map((r) => r.application_no) };
    });

    expect(central).toEqual(['42501', '42501']);
    expect(drive).toEqual({ outbox: '42501', view: F1.map((r) => r.applicationNo) });
    const rights = async (database: string, tables: readonly string[]): Promise<string[]> =>
      withAdmin(world, database, async (client) => {
        const found = await client.query<{ granted: string }>(
          "select t || ' ' || p as granted from unnest($1::text[]) t, unnest($2::text[]) p where has_table_privilege('prb_read', t, p)",
          [tables, PRIVILEGES],
        );
        return found.rows.map((r) => r.granted);
      });
    expect(
      await rights(CENTRAL, ['candidate_summary', 'drive_statistic', 'drive_statistic_run']),
    ).toEqual(['candidate_summary SELECT']);
    expect(await rights(DRIVE_A, ['summary_outbox'])).toEqual([]);
  });
});
