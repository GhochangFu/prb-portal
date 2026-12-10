// R1-24: the read functions of the dashboard (design 6.4, 11.2 item 3). They read the ready drives
// of drive_database with the time of their last statistics run, and the counts of drive_statistic
// of 1 drive, as sums by each column. Only this package reads these tables.
import { withAudit } from '@prb/audit';
import { CTX_C, MIGRATOR, withAdmin, withLogin, type AuditWorld } from '@prb/test-world';
import { sql, type Kysely, type Transaction } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  readDashboardDrives,
  readDriveStatistics,
  type DriveStatisticsView,
} from '../src/index.js';
import { insertStatisticRows, lockDriveStatistics } from '../src/tables.js';
import { signal, startSummaryWorld, type SummaryWorld } from './support/world.js';

const CENTRAL = 'prb_central';
const T0 = '2026-12-08T10:00:00.000Z';
const MAX_INT = 2147483647;

interface Row {
  stage: string | null;
  state: string | null;
  category: string | null;
  gender: string | null;
  district: string | null;
  post: string | null;
  application_count: number;
}

function row(
  stage: string | null,
  state: string | null,
  category: string | null,
  gender: string | null,
  district: string | null,
  post: string | null,
  application_count: number,
): Row {
  return { stage, state, category, gender, district, post, application_count };
}

// ST of the test-case file.
const ST_KPSI26: Row[] = [
  row('application', 'submitted', 'GEN', 'M', 'DJL', 'SI', 120),
  row('application', 'submitted', 'SC', 'F', 'KOL', 'SI', 35),
  row('application', 'draft', 'GEN', 'F', 'KOL', 'SI', 7),
  row('application', 'draft', null, null, null, null, 3),
];
const ST_WBPC26: Row[] = [
  row('application', 'submitted', 'OBC-A', 'M', 'DJL', 'Constable', 1234567),
];

const KPSI26_BODY: DriveStatisticsView = {
  driveCode: 'kpsi26',
  calculatedAt: new Date('2026-12-08T09:59:30.000Z'),
  applications: 165,
  byStage: [{ value: 'application', count: 165 }],
  byState: [
    { value: 'submitted', count: 155 },
    { value: 'draft', count: 10 },
  ],
  byCategory: [
    { value: 'GEN', count: 127 },
    { value: 'SC', count: 35 },
    { value: null, count: 3 },
  ],
  byGender: [
    { value: 'M', count: 120 },
    { value: 'F', count: 42 },
    { value: null, count: 3 },
  ],
  byDistrict: [
    { value: 'DJL', count: 120 },
    { value: 'KOL', count: 42 },
    { value: null, count: 3 },
  ],
  byPost: [
    { value: 'SI', count: 162 },
    { value: null, count: 3 },
  ],
};

const LISTS = ['byStage', 'byState', 'byCategory', 'byGender', 'byDistrict', 'byPost'] as const;

let sw: SummaryWorld;
let world: AuditWorld;
let db: Kysely<unknown>;

// The rows as the R1-04 job writes them (in its transaction).
async function writeRows(trx: Transaction<unknown>, drive: string, rows: Row[]): Promise<void> {
  await insertStatisticRows(trx, drive, JSON.stringify(rows));
}

async function writeRun(
  trx: Transaction<unknown>,
  drive: string,
  calculatedAt: string,
  applications: number,
  groups: number,
): Promise<void> {
  await sql`insert into public.drive_statistic_run
      (drive_code, calculated_at, application_count, group_count)
    values (${drive}, ${calculatedAt}::timestamptz, ${applications}, ${groups})
    on conflict (drive_code) do update
      set calculated_at = excluded.calculated_at, application_count = excluded.application_count,
        group_count = excluded.group_count`.execute(trx);
}

// Each test starts from ST: the rows and the run rows are deleted (prb_app has no DELETE on
// drive_statistic_run) and written again.
async function seedST(): Promise<void> {
  await sw.privilegedChange(CENTRAL, 'reset', async (trx) => {
    await sql`delete from public.drive_statistic`.execute(trx);
    await sql`delete from public.drive_statistic_run`.execute(trx);
  });
  await sw.change(CENTRAL, 'kpsi26', async (trx) => {
    await writeRows(trx, 'kpsi26', ST_KPSI26);
    await writeRun(trx, 'kpsi26', '2026-12-08T09:59:30.000Z', 165, 4);
  });
  await sw.change(CENTRAL, 'wbpc26', async (trx) => {
    await writeRows(trx, 'wbpc26', ST_WBPC26);
    await writeRun(trx, 'wbpc26', '2026-12-08T09:59:40.000Z', 1234567, 1);
  });
}

async function statisticRows(): Promise<unknown[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<Record<string, unknown>>(
      'select id::text as id, drive_code, stage, state, category, gender, district, post, application_count from drive_statistic order by id',
    );
    return found.rows;
  });
}

function sumOf(view: DriveStatisticsView, list: (typeof LISTS)[number]): number {
  return view[list].reduce((total, entry) => total + entry.count, 0);
}

beforeAll(async () => {
  sw = await startSummaryWorld();
  world = sw.world;
  await world.stateA('kpc26', 'kpsi26', 'wbpc26');
  // wbps26 (creating) and wbx26 (failed): registry rows only, as addUnreadyDrives.
  await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
    for (const [code, state] of [
      ['wbps26', 'creating'],
      ['wbx26', 'failed'],
    ] as const) {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, `prb_drive_${code}`, state],
      );
    }
  });
  db = world.appDb(CENTRAL);
});

afterAll(async () => {
  await world.stop();
});

beforeEach(async () => {
  await seedST();
});

describe('readDashboardDrives', () => {
  it('TC-R1-24-38 (read) lists only the ready drives with the run time', async () => {
    const drives = await readDashboardDrives(db);
    // drive_a and drive_b are the ready drives of the test world (stateA).
    expect(drives).toEqual([
      { driveCode: 'drive_a', calculatedAt: null },
      { driveCode: 'drive_b', calculatedAt: null },
      { driveCode: 'kpc26', calculatedAt: null },
      { driveCode: 'kpsi26', calculatedAt: new Date('2026-12-08T09:59:30.000Z') },
      { driveCode: 'wbpc26', calculatedAt: new Date('2026-12-08T09:59:40.000Z') },
    ]);
    const codes = drives.map((drive) => drive.driveCode);
    expect(codes).not.toContain('wbps26');
    expect(codes).not.toContain('wbx26');
  });
});

describe('readDriveStatistics', () => {
  it('TC-R1-24-39 (read) gives the sums of each column', async () => {
    const view = await readDriveStatistics(db, 'kpsi26');
    expect(view).toEqual(KPSI26_BODY);
    expect(view?.calculatedAt).toBeInstanceOf(Date);
    for (const list of LISTS) {
      expect(sumOf(view as DriveStatisticsView, list)).toBe(view?.applications);
    }
  });

  it('TC-R1-24-40 (read) a drive with no row and no run row', async () => {
    expect(await readDriveStatistics(db, 'kpc26')).toEqual({
      driveCode: 'kpc26',
      calculatedAt: null,
      applications: 0,
      byStage: [],
      byState: [],
      byCategory: [],
      byGender: [],
      byDistrict: [],
      byPost: [],
    });
  });

  it('TC-R1-24-41 (read) a run row with 0 applications', async () => {
    await sw.change(CENTRAL, 'kpc26', async (trx) => {
      await writeRun(trx, 'kpc26', '2026-12-08T09:59:50.000Z', 0, 0);
    });
    expect(await readDriveStatistics(db, 'kpc26')).toEqual({
      driveCode: 'kpc26',
      calculatedAt: new Date('2026-12-08T09:59:50.000Z'),
      applications: 0,
      byStage: [],
      byState: [],
      byCategory: [],
      byGender: [],
      byDistrict: [],
      byPost: [],
    });
  });

  it('TC-R1-24-42 (read) a code that is not a ready drive gives undefined', async () => {
    const before = await statisticRows();
    const codes = [
      'zz99',
      'wbps26',
      'wbx26',
      'KPSI26',
      "kpsi26'--",
      'kpsi26 or 1=1',
      'a' + 'b'.repeat(52),
      'a' + 'b'.repeat(53),
      '\u0000',
    ];
    for (const code of codes) {
      expect(await readDriveStatistics(db, code), code).toBeUndefined();
    }
    expect(await statisticRows()).toEqual(before);
  });

  it('TC-R1-24-47 (read) does not wait for the lock of the job', async () => {
    const job = world.appDb(CENTRAL, 1);
    const written = signal();
    const commit = signal();
    try {
      // The transaction J of the job: it holds the lock and does not commit yet.
      const done = withAudit(job, { ...CTX_C, objectId: 'kpsi26' }, async (trx) => {
        await lockDriveStatistics(trx, 'kpsi26');
        await sql`delete from public.drive_statistic where drive_code = 'kpsi26'`.execute(trx);
        await writeRows(trx, 'kpsi26', [
          row('application', 'submitted', 'GEN', 'M', 'DJL', 'SI', 200),
        ]);
        await writeRun(trx, 'kpsi26', T0, 200, 1);
        written.release();
        await commit.promise;
      });
      await written.promise;
      const started = Date.now();
      const view = await readDriveStatistics(db, 'kpsi26');
      expect(Date.now() - started).toBeLessThan(1000);
      expect(view).toEqual(KPSI26_BODY);
      commit.release();
      await done;
      const after = await readDriveStatistics(db, 'kpsi26');
      expect(after?.applications).toBe(200);
      expect(after?.calculatedAt).toEqual(new Date(T0));
      for (const list of LISTS) {
        expect(sumOf(after as DriveStatisticsView, list)).toBe(200);
      }
    } finally {
      commit.release();
      await job.destroy();
    }
  });

  it('TC-R1-24-49 (read) the largest count has no overflow', async () => {
    await sw.privilegedChange(CENTRAL, 'wbpc26', async (trx) => {
      await sql`delete from public.drive_statistic where drive_code = 'wbpc26'`.execute(trx);
    });
    await sw.change(CENTRAL, 'wbpc26', async (trx) => {
      await writeRows(trx, 'wbpc26', [
        row('application', 'submitted', 'GEN', 'M', 'DJL', 'Constable', MAX_INT),
        row('application', 'submitted', 'GEN', 'M', 'DJL', 'SI', MAX_INT),
      ]);
      await writeRun(trx, 'wbpc26', T0, 0, 2);
    });
    const view = await readDriveStatistics(db, 'wbpc26');
    expect(view?.applications).toBe(4294967294);
    expect(view?.byPost).toEqual([
      { value: 'Constable', count: MAX_INT },
      { value: 'SI', count: MAX_INT },
    ]);
  });

  it('TC-R1-24-50 (read) keeps the Bengali text', async () => {
    const district = 'দার্জিলিং'.normalize('NFC');
    const post = 'কনস্টেবল'.normalize('NFC');
    await sw.change(CENTRAL, 'kpsi26', async (trx) => {
      await writeRows(trx, 'kpsi26', [
        row('application', 'submitted', 'GEN', 'M', district, post, 4),
      ]);
    });
    const stored = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ district: string; post: string }>(
        'select district, post from drive_statistic where application_count = 4',
      );
      return found.rows[0];
    });
    const view = await readDriveStatistics(db, 'kpsi26');
    expect(view?.applications).toBe(169);
    expect(view?.byDistrict).toContainEqual({ value: stored?.district, count: 4 });
    expect(view?.byPost).toContainEqual({ value: stored?.post, count: 4 });
    expect(stored?.district).toBe(district);
    expect(stored?.post).toBe(post);
  });
});
