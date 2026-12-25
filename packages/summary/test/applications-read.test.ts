// R1-23: the read of the summary rows of 1 candidate for "My applications" (design 6.4). The page
// reads only the candidate summary: 1 statement on prb_central as prb_app, with parameters, no lock
// and no write.
import { withAdmin, type AuditWorld } from '@prb/test-world';
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readCandidateApplications } from '../src/index.js';
import { startSummaryWorld, type SummaryWorld } from './support/world.js';

const CENTRAL = 'prb_central';
// The ready drives of the test world (stateA).
const DA = 'drive_a';
const DB = 'drive_b';
const T1 = '2024-03-10T06:30:00.000Z';
const HOUR = 3_600_000;

function at(base: string, hours: number): string {
  return new Date(Date.parse(base) + hours * HOUR).toISOString();
}

interface Seed {
  driveCode: string;
  applicationId: number;
  candidateId: string | null;
  applicationNo: string | null; // null: a draft (negative id, R1-23 L16)
  state: string | null;
  paymentState: string | null;
  changedAt: string;
  version?: number;
  deleted?: boolean;
}

let sw: SummaryWorld;
let world: AuditWorld;
let db: Kysely<unknown>;

// As the superuser with no trigger; each value is a parameter.
async function seed(rows: readonly Seed[]): Promise<void> {
  await world.guardOff(CENTRAL, async (admin) => {
    for (const r of rows) {
      await admin.query(
        'insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted) values ($1, $2, $3, $4, $5, $6, null, $7, $8, $9)',
        [
          r.driveCode,
          r.applicationId,
          r.candidateId,
          r.applicationNo,
          r.state,
          r.paymentState,
          r.changedAt,
          r.version ?? 1,
          r.deleted ?? false,
        ],
      );
    }
  });
}

async function rowsAndCounts(): Promise<unknown> {
  return withAdmin(world, CENTRAL, async (client) => {
    const rows = await client.query(
      'select drive_code, application_id::int as id, version::int as version, copied_at::text as copied_at from candidate_summary order by drive_code collate "C", application_id',
    );
    const events = await client.query<{ n: number }>('select count(*)::int as n from audit_event');
    const changes = await client.query<{ n: number }>(
      'select count(*)::int as n from audit_change',
    );
    return { rows: rows.rows, events: events.rows[0]?.n, changes: changes.rows[0]?.n };
  });
}

// The rows of TC-R1-23-12 (reader).
const ROWS: readonly Seed[] = [
  {
    driveCode: DA,
    applicationId: 1,
    candidateId: 'cand-a',
    applicationNo: 'AA000001',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: T1,
  },
  {
    driveCode: DB,
    applicationId: -1,
    candidateId: 'cand-a',
    applicationNo: null,
    state: 'draft',
    paymentState: null,
    changedAt: at(T1, 2),
  },
  {
    driveCode: DA,
    applicationId: 2,
    candidateId: 'cand-b',
    applicationNo: 'AA000002',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: T1,
  },
  {
    driveCode: DB,
    applicationId: 3,
    candidateId: null,
    applicationNo: 'BB000003',
    state: 'submitted',
    paymentState: 'pending',
    changedAt: T1,
    deleted: true,
  },
];

beforeAll(async () => {
  sw = await startSummaryWorld();
  world = sw.world;
  await world.stateA();
  db = world.appDb(CENTRAL);
});

afterAll(async () => {
  await world.stop();
});

beforeEach(async () => {
  await world.guardOff(CENTRAL, async (admin) => {
    await admin.query('delete from public.candidate_summary');
  });
});

describe('readCandidateApplications', () => {
  it('TC-R1-23-12 (reader) gives only the rows of the candidate that are not deleted', async () => {
    await seed(ROWS);
    expect(await readCandidateApplications(db, 'cand-a')).toStrictEqual([
      {
        driveCode: DB,
        applicationNo: null,
        applicationState: 'draft',
        paymentState: null,
        changedAt: new Date(at(T1, 2)),
        editCount: null,
        configVersion: null,
      },
      {
        driveCode: DA,
        applicationNo: 'AA000001',
        applicationState: 'submitted',
        paymentState: 'not_required',
        changedAt: new Date(T1),
        editCount: null,
        configVersion: null,
      },
    ]);
    expect(await readCandidateApplications(db, 'cand-none')).toStrictEqual([]);
  });

  it('TC-R1-23-16 (reader) the order is changed_at descending, then drive_code', async () => {
    const base = { state: 'submitted', paymentState: 'not_required' } as const;
    await seed([
      // The same time: the lower code in code-point order is first. Seeded in the other order.
      {
        ...base,
        driveCode: DB,
        applicationId: 1,
        candidateId: 'cand-a',
        applicationNo: 'B1',
        changedAt: T1,
      },
      {
        ...base,
        driveCode: DA,
        applicationId: 1,
        candidateId: 'cand-a',
        applicationNo: 'A1',
        changedAt: T1,
      },
      // Different times: the later row is first, whatever its code.
      {
        ...base,
        driveCode: DA,
        applicationId: 2,
        candidateId: 'cand-c',
        applicationNo: 'A2',
        changedAt: T1,
      },
      {
        ...base,
        driveCode: DB,
        applicationId: 2,
        candidateId: 'cand-c',
        applicationNo: 'B2',
        changedAt: at(T1, 1),
      },
    ]);
    const a = await readCandidateApplications(db, 'cand-a');
    expect(a.map((r) => r.driveCode)).toStrictEqual([DA, DB]);
    const c = await readCandidateApplications(db, 'cand-c');
    expect(c.map((r) => r.applicationNo)).toStrictEqual(['B2', 'A2']);
  });

  it('TC-R1-23-10 (reader) a candidate ID with SQL text is a value', async () => {
    await seed(ROWS);
    await expect(readCandidateApplications(db, "x' or '1'='1")).resolves.toStrictEqual([]);
    const rows = await sw.summaryRows();
    expect(rows).toHaveLength(ROWS.length);
  });

  it('TC-R1-23-17 (reader) a read changes no row', async () => {
    await seed(ROWS);
    const before = await rowsAndCounts();
    for (let i = 0; i < 3; i += 1) {
      await readCandidateApplications(db, 'cand-a');
    }
    expect(await rowsAndCounts()).toStrictEqual(before);
  });
});
