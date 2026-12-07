// Test support of R1-04 (outbox and candidate summary): the fixtures F1 and F2, the groups of
// their rows, and some helpers. This package does not import @prb/audit.
import { sql, type Transaction } from 'kysely';
import { driveDb, withAdmin, withLogin } from './clients.js';
import { MIGRATOR, type AuditWorld } from './world.js';

// ctxC of the test-case file. The test adds objectId = the application_no.
export const CTX_C = {
  actorId: 'cand-0001',
  actorRole: 'candidate',
  action: 'application.update',
  objectType: 'application',
  ip: '203.0.113.7',
  requestId: 'req-0001',
} as const;
// ctxS of the test-case file.
export const CTX_S = {
  actorId: 'test-job',
  actorRole: 'system',
  action: 'test.summary',
  ip: null,
} as const;

export interface SummaryApplication {
  applicationNo: string;
  candidateId: string | null;
  state: string | null;
  stage: string | null;
  paymentState: string | null;
  caste: string | null;
  gender: string | null;
  district: string | null;
  post: string | null;
}

function row(
  applicationNo: string,
  candidateId: string,
  state: string,
  paymentState: string | null,
  group: readonly [string | null, string | null, string | null, string | null],
): SummaryApplication {
  const [caste, gender, district, post] = group;
  return {
    applicationNo,
    candidateId,
    state,
    stage: 'application',
    paymentState,
    caste,
    gender,
    district,
    post,
  };
}

// The 6 rows of drive_a (ids 1 to 6).
export const F1: readonly SummaryApplication[] = [
  row('A-0001', 'cand-0001', 'submitted', 'paid', ['SC', 'M', 'Kolkata', 'Constable']),
  row('A-0002', 'cand-0002', 'submitted', 'pending', ['SC', 'M', 'Kolkata', 'Constable']),
  row('A-0003', 'cand-0003', 'draft', null, ['UR', 'F', 'Howrah', 'Constable']),
  row('A-0004', 'cand-0004', 'submitted', 'paid', ['OBC-A', 'F', 'পূর্ব মেদিনীপুর', 'Lady Constable']),
  row('A-0005', 'cand-0005', 'draft', null, [null, null, null, null]),
  row('A-0006', 'cand-0006', 'submitted', 'paid', ['SC', 'M', 'Kolkata', 'Constable']),
];

// The 2 rows of drive_b (ids 1 and 2).
export const F2: readonly SummaryApplication[] = [
  row('B-0001', 'cand-0001', 'submitted', 'paid', ['ST', 'M', 'Darjeeling', 'SI']),
  row('B-0002', 'cand-0007', 'submitted', 'paid', ['ST', 'M', 'Darjeeling', 'SI']),
];

// The groups of F1 and F2: stage, state, category, gender, district, post.
export const GROUPS: Record<'G1' | 'G2' | 'G3' | 'G4' | 'GB', readonly (string | null)[]> = {
  G1: ['application', 'submitted', 'SC', 'M', 'Kolkata', 'Constable'],
  G2: ['application', 'draft', 'UR', 'F', 'Howrah', 'Constable'],
  G3: ['application', 'submitted', 'OBC-A', 'F', 'পূর্ব মেদিনীপুর', 'Lady Constable'],
  G4: ['application', 'draft', null, null, null, null],
  GB: ['application', 'submitted', 'ST', 'M', 'Darjeeling', 'SI'],
};

// A change as prb_app in its own audited transaction. The test file makes it with withAudit.
export type AuditedChange = (
  database: string,
  objectId: string,
  fn: (trx: Transaction<unknown>) => Promise<void>,
) => Promise<void>;

// 1 audited insert for each row, in order. Each value is a parameter. The columns candidate_id,
// state and stage come with the migration 0003_outbox_summary.
export async function insertApplications(
  change: AuditedChange,
  database: string,
  rows: readonly SummaryApplication[],
): Promise<void> {
  for (const r of rows) {
    await change(database, r.applicationNo, async (trx) => {
      await sql`insert into application
        (application_no, name, candidate_id, state, stage, payment_state, caste, gender, district, post)
        values (${r.applicationNo}, ${`Test ${r.applicationNo}`}, ${r.candidateId}, ${r.state},
          ${r.stage}, ${r.paymentState}, ${r.caste}, ${r.gender}, ${r.district}, ${r.post})`.execute(
        trx,
      );
    });
  }
}

const COUNTED = ['prb_central', driveDb('drive_a'), driveDb('drive_b')] as const;

// The count of audit_event and of audit_change of prb_central and of each drive database.
export async function auditCounts(
  world: AuditWorld,
): Promise<Record<string, { event: number; change: number }>> {
  const result: Record<string, { event: number; change: number }> = {};
  for (const database of COUNTED) {
    result[database] = await withAdmin(world, database, async (client) => {
      const event = await client.query<{ n: number }>('select count(*)::int as n from audit_event');
      const change = await client.query<{ n: number }>(
        'select count(*)::int as n from audit_change',
      );
      return { event: event.rows[0]?.n ?? -1, change: change.rows[0]?.n ?? -1 };
    });
  }
  return result;
}

// The registry rows drive_c1 (creating) and drive_f1 (failed) of TC-R1-02-31, as prb_migrator.
// The databases stay empty: they do not exist.
export async function addUnreadyDrives(world: AuditWorld): Promise<void> {
  await withLogin(world, MIGRATOR, 'prb_central', async (client) => {
    for (const [code, state] of [
      ['drive_c1', 'creating'],
      ['drive_f1', 'failed'],
    ] as const) {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, driveDb(code), state],
      );
    }
  });
}
