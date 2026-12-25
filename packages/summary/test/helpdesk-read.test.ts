// R1-25: the reads of the candidate summary for the helpdesk search (store part). Each read is
// 1 statement on prb_central as prb_app, with parameters, no lock and no write.
import type { AuditWorld } from '@prb/test-world';
import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  applicationsByNoStatement,
  FIND_BY_NO_LIMIT,
  findApplicationsByNo,
  readApplicationsOfCandidates,
} from '../src/index.js';
import { startSummaryWorld, type SummaryWorld } from './support/world.js';

const CENTRAL = 'prb_central';
const DA = 'drive_a';
const DB = 'drive_b';
const T1 = '2024-03-10T06:30:00.000Z';
const HOUR = 3_600_000;
const FIND_LIMIT = 50;

function at(base: string, hours: number): string {
  return new Date(Date.parse(base) + hours * HOUR).toISOString();
}

interface Seed {
  driveCode: string;
  applicationId: number;
  candidateId: string | null;
  applicationNo: string | null;
  state: string | null;
  paymentState: string | null;
  changedAt: string;
  deleted?: boolean;
}

let sw: SummaryWorld;
let world: AuditWorld;
let db: Kysely<unknown>;

async function seed(rows: readonly Seed[]): Promise<void> {
  await world.guardOff(CENTRAL, async (admin) => {
    for (const r of rows) {
      await admin.query(
        'insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted) values ($1, $2, $3, $4, $5, $6, null, $7, 1, $8)',
        [
          r.driveCode,
          r.applicationId,
          r.candidateId,
          r.applicationNo,
          r.state,
          r.paymentState,
          r.changedAt,
          r.deleted ?? false,
        ],
      );
    }
  });
}

function row(
  driveCode: string,
  applicationId: number,
  candidateId: string | null,
  applicationNo: string | null,
  changedAt: string,
  extra: Partial<Seed> = {},
): Seed {
  return {
    driveCode,
    applicationId,
    candidateId,
    applicationNo,
    state: applicationNo === null ? 'draft' : 'submitted',
    paymentState: applicationNo === null ? null : 'not_required',
    changedAt,
    ...extra,
  };
}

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

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  Plans?: PlanNode[];
}

function nodesOf(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(nodesOf)];
}

describe('findApplicationsByNo', () => {
  it('TC-R1-25-24 (store) KS26000001 gives 1 row; a deleted row, a draft and a row with no candidate give []', async () => {
    await seed([
      row(DA, 1, 'cand-a', 'KS26000001', T1),
      row(DB, 2, null, 'KS26000002', T1, { deleted: true }),
      row(DB, -1, 'cand-b', null, T1),
      row(DA, 3, null, 'KS26000003', T1),
    ]);
    expect(await findApplicationsByNo(db, 'KS26000001')).toStrictEqual([
      { candidateId: 'cand-a', driveCode: DA },
    ]);
    for (const no of ['KS26000002', 'KS26000003', 'KS26000004', "KS26000001' or '1'='1", '']) {
      expect(await findApplicationsByNo(db, no), no).toStrictEqual([]);
    }
  });

  it('TC-R1-25-24 (store) the same number in 2 drives gives 2 rows in the order of drive_code, and the read has a limit', async () => {
    await seed([row(DB, 1, 'cand-a', 'KS26000001', T1), row(DA, 5, 'cand-b', 'KS26000001', T1)]);
    expect(await findApplicationsByNo(db, 'KS26000001')).toStrictEqual([
      { candidateId: 'cand-b', driveCode: DA },
      { candidateId: 'cand-a', driveCode: DB },
    ]);
    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        "insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, changed_at, version) select 'drive_a', 100 + g, 'many-' || g, 'KS26000009', 'submitted', 'not_required', now(), 1 from pg_catalog.generate_series(1, $1) g",
        [FIND_LIMIT + 10],
      );
    });
    // limit + 1 rows: the caller sees that the read was cut (a gate finding: no silent cut).
    expect(await findApplicationsByNo(db, 'KS26000009')).toHaveLength(FIND_LIMIT + 1);
  });

  it('TC-R1-25-24 (store) exactly FIND_BY_NO_LIMIT rows give FIND_BY_NO_LIMIT rows; 1 more gives FIND_BY_NO_LIMIT + 1', async () => {
    expect(FIND_BY_NO_LIMIT).toBe(FIND_LIMIT);
    const insert = (from: number, to: number) =>
      world.guardOff(CENTRAL, async (admin) => {
        await admin.query(
          "insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, changed_at, version) select 'drive_a', 100 + g, 'many-' || g, 'KS26000009', 'submitted', 'not_required', now(), 1 from pg_catalog.generate_series($1::int, $2::int) g",
          [from, to],
        );
      });
    await insert(1, FIND_LIMIT);
    expect(await findApplicationsByNo(db, 'KS26000009')).toHaveLength(FIND_LIMIT);
    await insert(FIND_LIMIT + 1, FIND_LIMIT + 1);
    expect(await findApplicationsByNo(db, 'KS26000009')).toHaveLength(FIND_LIMIT + 1);
  });

  it('TC-R1-25-24 (store) the statement uses the index candidate_summary_application_no_idx', async () => {
    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        "insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, changed_at, version) select 'drive_a', g, 'c-' || g, 'KS' || lpad(g::text, 8, '0'), 'submitted', 'not_required', now(), 1 from pg_catalog.generate_series(1, 6000) g",
      );
      await admin.query('analyze candidate_summary');
    });
    const statement = applicationsByNoStatement('KS00000042');
    const names = await db.transaction().execute(async (trx) => {
      await sql`set local enable_seqscan = off`.execute(trx);
      const result = await sql<{
        'QUERY PLAN': { Plan: PlanNode }[];
      }>`explain (format json) ${statement}`.execute(trx);
      const plan = result.rows[0]?.['QUERY PLAN'][0]?.Plan;
      if (plan === undefined) throw new Error('no plan');
      return nodesOf(plan).map((node) => node['Index Name']);
    });
    expect(names).toContain('candidate_summary_application_no_idx');
  });
});

describe('readApplicationsOfCandidates', () => {
  it('TC-R1-25-40 (store) gives no deleted row, in the order changed_at descending then drive_code, and no entry for a candidate with no row', async () => {
    await seed([
      row(DA, 1, 'cand-a', 'AA000001', T1),
      row(DB, -1, 'cand-a', null, at(T1, 2)),
      row(DA, 2, 'cand-b', 'AA000002', T1),
      row(DB, 3, null, 'BB000003', T1, { deleted: true }),
      row(DA, 4, 'cand-c', 'CC000004', T1),
    ]);
    const map = await readApplicationsOfCandidates(db, ['cand-a', 'cand-b', 'cand-z']);
    expect([...map.keys()].sort()).toStrictEqual(['cand-a', 'cand-b']);
    expect(map.get('cand-a')).toStrictEqual([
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
    expect(map.get('cand-b')?.map((r) => r.applicationNo)).toStrictEqual(['AA000002']);
  });

  it('TC-R1-25-40 (store) an empty list gives an empty map', async () => {
    expect((await readApplicationsOfCandidates(db, [])).size).toBe(0);
  });
});
