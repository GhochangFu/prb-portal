// The test support of @prb/summary: the test world of R1-03 with the helpers of the summary tests.
import { withAudit, type AuditLogger } from '@prb/audit';
import {
  CTX_C,
  F1,
  F2,
  MIGRATOR,
  driveDb,
  insertApplications,
  startAuditWorld,
  withAdmin,
  type AuditedChange,
  type AuditWorld,
} from '@prb/test-world';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { runSummaryCopy } from '../../src/index.js';

export interface LogLine {
  level: 'info' | 'error';
  fields: Record<string, unknown>;
  message?: string;
}

// A logger that keeps each info and error call.
export function recordingLogger(): { logger: AuditLogger; lines: LogLine[] } {
  const lines: LogLine[] = [];
  const push = (level: LogLine['level'], fields: object, message?: string): void => {
    lines.push({
      level,
      fields: { ...fields },
      ...(message === undefined ? {} : { message }),
    });
  };
  return {
    lines,
    logger: {
      info(fields, message) {
        push('info', fields, message);
      },
      error(fields, message) {
        push('error', fields, message);
      },
    },
  };
}

export interface Signal {
  promise: Promise<void>;
  release(): void;
}

// A promise that the test resolves with release().
export function signal(): Signal {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

// All columns of a summary row. The times are text: a Date keeps only milliseconds.
export interface SummaryRow {
  drive_code: string;
  application_id: number;
  candidate_id: string | null;
  application_no: string;
  application_state: string | null;
  payment_state: string | null;
  current_stage: string | null;
  changed_at: string;
  version: number;
  deleted: boolean; // item plan L6
  copied_at: string;
  edit_count: number | null; // R1-84
  config_version: number | null; // R1-86
}

export interface OutboxRow {
  id: number;
  application_id: number;
  version: number;
  payload: Record<string, unknown>;
  processed_at: string | null;
}

export interface SummaryWorld {
  world: AuditWorld;
  // An audited change as prb_app: withAudit with CTX_C and objectId = the application_no.
  change: AuditedChange;
  // The same as prb_migrator (member of prb_owner), on its own connection. prb_app has no DELETE
  // on application (R1-04 Q6 answer (2026-12-07), drive migration 0004): a delete needs this
  // login. The audit_event row has the actor of CTX_C; audit_change records the database user.
  privilegedChange: AuditedChange;
  stateB(): Promise<void>; // world.stateA()
  // stateB (with the more drives), F1 in drive_a, F2 in drive_b, 1 copy run, then the link.
  stateB1(...moreDrives: string[]): Promise<void>;
  summaryRows(): Promise<SummaryRow[]>; // in the order drive_code, application_id
  outboxRows(database: string): Promise<OutboxRow[]>; // in the order of id
  // The count of rows that differ between the summary of the drive and its drive rows: a summary
  // row with no drive row that is not marked deleted (deleted true and candidate_id null, item
  // plan L6), a drive row with a summary_version higher than 0 and no summary row, or a pair that
  // is not equal (deleted must be false). Each payload, also one without a candidate, writes a
  // summary row (lead ruling of the item gate R1-04, finding 1): only a drive row with
  // summary_version 0 can have no summary row.
  summaryMismatches(code: string): Promise<number>;
}

// The reason of each change by the migration login in the tests (R1-42).
export const PRIVILEGED_REASON = 'test: privileged change';

const SILENT: AuditLogger = {
  info: () => undefined,
  error: () => undefined,
};

export async function startSummaryWorld(): Promise<SummaryWorld> {
  const world = await startAuditWorld();
  // 1 pool of prb_app for each database. stateA destroys the pools of world.appDb.
  const pools = new Map<string, Kysely<unknown>>();
  const appDb = (database: string): Kysely<unknown> => {
    let db = pools.get(database);
    if (db === undefined) {
      db = world.appDb(database);
      pools.set(database, db);
    }
    return db;
  };
  const change: AuditedChange = (database, objectId, fn) =>
    withAudit(appDb(database), { ...CTX_C, objectId }, fn);

  const privilegedChange: AuditedChange = async (database, objectId, fn) => {
    const pool = new pg.Pool({
      connectionString: world.urlFor(MIGRATOR.user, MIGRATOR.password, database),
      max: 1,
    });
    pool.on('error', () => undefined);
    const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
    try {
      // R1-42: a privileged delete needs a reason (trigger audit_delete_guard).
      await withAudit(db, { ...CTX_C, objectId, reason: PRIVILEGED_REASON }, fn);
    } finally {
      await db.destroy();
    }
  };

  const stateB = async (...moreDrives: string[]): Promise<void> => {
    pools.clear();
    await world.stateA(...moreDrives);
  };

  return {
    world,
    change,
    privilegedChange,
    stateB: () => stateB(),
    async stateB1(...moreDrives) {
      await stateB(...moreDrives);
      await insertApplications(change, driveDb('drive_a'), F1);
      await insertApplications(change, driveDb('drive_b'), F2);
      await runSummaryCopy({ centralDatabaseUrl: world.appUrl, logger: SILENT });
      await world.link();
    },
    summaryRows: () =>
      withAdmin(world, 'prb_central', async (client) => {
        const found = await client.query<SummaryRow>(
          'select drive_code, application_id::int as application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at::text as changed_at, version::int as version, deleted, copied_at::text as copied_at, edit_count, config_version from candidate_summary order by drive_code collate "C", application_id',
        );
        return found.rows;
      }),
    outboxRows: (database) =>
      withAdmin(world, database, async (client) => {
        const found = await client.query<OutboxRow>(
          'select id::int as id, application_id::int as application_id, version::int as version, payload, processed_at::text as processed_at from summary_outbox order by id',
        );
        return found.rows;
      }),
    async summaryMismatches(code) {
      // All drive rows, as 1 jsonb value. changed_at is the text of the timestamptz, with the
      // microseconds.
      const driveRows = await withAdmin(world, driveDb(code), async (client) => {
        const found = await client.query<{ rows: unknown }>(
          "select coalesce(jsonb_agg(r), '[]'::jsonb) as rows from (select a.id, a.candidate_id, a.application_no, a.state, a.payment_state, a.stage, a.changed_at, a.summary_version, a.edit_count, a.config_version from application a) r",
        );
        return found.rows[0]?.rows;
      });
      return withAdmin(world, 'prb_central', async (client) => {
        const found = await client.query<{ n: number }>(
          'select count(*)::int as n from (select * from candidate_summary where drive_code = $1) s full join jsonb_to_recordset($2::jsonb) as d(id bigint, candidate_id text, application_no text, state text, payment_state text, stage text, changed_at timestamptz, summary_version bigint, edit_count integer, config_version integer) on s.application_id = d.id where (d.id is null and not (s.deleted and s.candidate_id is null)) or (s.application_id is null and d.summary_version > 0) or (s.application_id is not null and d.id is not null and (s.candidate_id, s.application_no, s.application_state, s.payment_state, s.current_stage, s.changed_at, s.version, s.deleted, s.edit_count, s.config_version) is distinct from (d.candidate_id, d.application_no, d.state, d.payment_state, d.stage, d.changed_at, d.summary_version, false, d.edit_count, d.config_version))',
          [code, JSON.stringify(driveRows)],
        );
        return found.rows[0]?.n ?? -1;
      });
    },
  };
}
