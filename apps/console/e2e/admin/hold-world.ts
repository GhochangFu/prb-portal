// The held-application helpers of the console e2e tests (R1-68 Task 14). Test support (no test).
// The console e2e services have no candidate group and no worker (R1-26 planner decision D20, plan
// edit E7): the candidates come from duplicateWorld().candidate, and the application rows and the
// open hold row are fixed inserts as the superuser in the drive database prb_drive_kpsi26 with no
// trigger, with parameters only. reset() makes the start of each hold test: no hold row and no
// application row in kpsi26, and the reset of duplicateWorld (no candidate, the clock of M at T26).
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import type { DuplicateE2e } from './duplicate-world';
import { T26 } from './duplicate-world';
import { readState } from './state';
import type { Row, World } from './world';

export const HOLD_DRIVE = 'kpsi26';
export const RD = 'Same person: the first application stays valid';

export interface HoldE2e {
  reset(): Promise<void>;
  // 2 candidates (duplicateWorld.candidate), 2 submitted application rows (numbers[0] valid,
  // numbers[1] held with the state 'held') and 1 open hold row. Gives the hold ID.
  seedHold(input?: {
    heldName?: string;
    validName?: string;
    numbers?: [string, string];
  }): Promise<string>;
  holdRow(id: string): Promise<Row | undefined>;
  applicationState(applicationNo: string): Promise<string | undefined>;
  // The count of the audit events application.hold_decided of the hold in kpsi26.
  decidedEvents(id: string): Promise<number>;
}

const HOUR_MS = 3_600_000;

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

// The superuser on prb_drive_kpsi26 with no trigger (a test set-up, not a change of the portal).
async function onDrive<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = new URL(setting('PRB_E2E_ADMIN_URL'));
  url.pathname = `/prb_drive_${HOLD_DRIVE}`;
  const client = new pg.Client({ connectionString: url.toString() });
  client.on('error', () => undefined);
  await client.connect();
  try {
    await client.query('set session_replication_role = replica');
    return await fn(client);
  } finally {
    await client.end();
  }
}

// 1 application row of the seed (no trigger: no audit row and no outbox row).
async function appRow(
  c: pg.Client,
  input: { no: string; name: string; candidateId: string; state: string; submittedAt: string },
): Promise<string> {
  const result = await c.query<{ id: string }>(
    'insert into public.application (application_no, name, candidate_id, state, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, $2, $3, $4, 0, \'not_required\', 1, $5, \'{"name":"x"}\'::jsonb, \'Kolkata\', \'{"set":"constable2024","items":["a"]}\'::jsonb, \'["name"]\'::jsonb, \'{"photo":{"textVersion":1},"signature":{"textVersion":1}}\'::jsonb, $6::timestamptz) returning id::text as id',
    [input.no, input.name, input.candidateId, input.state, `${HOLD_DRIVE}.v1`, input.submittedAt],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('no application row');
  return id;
}

export function holdWorld(_world: World, dup: DuplicateE2e): HoldE2e {
  let seeds = 0;
  // A new candidate with a mobile number of its own (the date of birth and the father differ, so
  // the duplicate check of R1-08 has no pair).
  const candidate = (name: string): ReturnType<DuplicateE2e['candidate']> => {
    seeds += 1;
    const n = String(seeds).padStart(2, '0');
    return dup.candidate({
      name,
      dateOfBirth: `199${String(seeds % 10)}-0${String((seeds % 9) + 1)}-1${String(seeds % 10)}`,
      mobile: `98765068${n}`,
      father: `FATHER ${n}`,
    });
  };

  return {
    async reset() {
      await onDrive(async (c) => {
        await c.query('delete from public.application_hold');
        // R1-17: the documents, the messages and the todo rows of an application (foreign keys).
        await c.query('delete from public.application_document');
        await c.query('delete from public.application_message');
        await c.query('delete from public.document_todo');
        await c.query('delete from public.summary_outbox');
        await c.query('delete from public.application');
      });
      await dup.reset();
    },
    async seedHold(input = {}) {
      const [validNo, heldNo] = input.numbers ?? ['TN24000001', 'TN24000002'];
      const valid = await candidate(input.validName ?? 'ANANYA MONDAL');
      const held = await candidate(input.heldName ?? 'ANANYA MANDAL');
      const validAt = new Date(T26 - 2 * HOUR_MS).toISOString();
      const heldAt = new Date(T26 - HOUR_MS).toISOString();
      return onDrive(async (c) => {
        const validId = await appRow(c, {
          no: validNo,
          name: valid.name,
          candidateId: valid.id,
          state: 'submitted',
          submittedAt: validAt,
        });
        const heldId = await appRow(c, {
          no: heldNo,
          name: held.name,
          candidateId: held.id,
          state: 'held',
          submittedAt: heldAt,
        });
        const id = randomUUID();
        await c.query(
          "insert into public.application_hold (id, application_id, valid_application_id, trigger, held_at) values ($1::uuid, $2::bigint, $3::bigint, 'submit', $4::timestamptz)",
          [id, heldId, validId, heldAt],
        );
        return id;
      });
    },
    holdRow: (id) =>
      onDrive(async (c) => {
        const result = await c.query<Row>(
          'select status, decided_by::text as decided_by, decision_reason from public.application_hold where id = $1::uuid',
          [id],
        );
        return result.rows[0];
      }),
    applicationState: (applicationNo) =>
      onDrive(async (c) => {
        const result = await c.query<{ state: string }>(
          'select state from public.application where application_no = $1',
          [applicationNo],
        );
        return result.rows[0]?.state;
      }),
    decidedEvents: (id) =>
      onDrive(async (c) => {
        const result = await c.query<{ n: string }>(
          "select count(*)::text as n from public.audit_event where action = 'application.hold_decided' and object_id = $1",
          [id],
        );
        return Number(result.rows[0]?.n ?? '0');
      }),
  };
}
