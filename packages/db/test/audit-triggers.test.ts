// R1-03 migration 0002, part 4: the data triggers (audit_row, audit_truncate), the actor context
// and the runner check (design 14.2). Each statement is a literal and each value is a parameter.
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDriveDatabase,
  MigrationError,
  migrateAllDrives,
  migrateCentral,
  type DriveDatabase,
  type MigrationOptions,
} from '../src/index.js';
import type { CentralDatabase } from '../src/schema.js';
import { withTestActor } from './support/actor.js';
import { attempt } from './support/attempt.js';
import { CENTRAL_BROKEN, DRIVE_BROKEN, WRONG_KEY } from './support/broken-triggers.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { createLogin } from './support/sql.js';
import {
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  SQL_WRITER_1,
  startWorld,
  type World,
} from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const WRITER = SQL_WRITER_1;
const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const MISSING = 'audit_context_missing';

// The text of the test case TC-R1-03-30: a new table and its grants, no trigger statement.
const NEW_TABLE =
  'create table t_new (id int generated always as identity, v text); grant select, insert on t_new to prb_app; grant usage on sequence t_new_id_seq to prb_app;';

// The values of ctx1 for the 7 settings of the actor context (no reason, no order number).
const CTX1 = [
  'cand-0001',
  'candidate',
  '203.0.113.7',
  'Mozilla/5.0 (Linux; Android 14)',
  'req-0001',
];
const CTX1_VALUES = [...CTX1, '', ''];

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// The 7 set_config calls of the actor context, for the open transaction of the client.
async function setContext(client: pg.Client, values: readonly string[]): Promise<pg.QueryResult> {
  return client.query(
    "select set_config('prb.actor_id', $1, true), set_config('prb.actor_role', $2, true), set_config('prb.ip', $3, true), set_config('prb.device', $4, true), set_config('prb.request_id', $5, true), set_config('prb.reason', $6, true), set_config('prb.order_no', $7, true)",
    [...values],
  );
}

function opts(dir: string): MigrationOptions {
  return { url: world.migratorUrl, migrationsDir: dir };
}

// A typed Kysely instance on one database, as the superuser of the test server.
function adminKysely<DB>(database: string): Kysely<DB> {
  const url = new URL(world.adminUrl);
  url.pathname = `/${database}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
  pool.on('error', () => undefined);
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}

interface TriggerRow {
  table: string;
  name: string;
  enabled: string;
  type: number; // tgtype
  row: boolean;
  before: boolean;
  insert: boolean;
  update: boolean;
  delete: boolean;
  truncate: boolean;
  fn: string;
  qual: boolean; // a WHEN condition
  columns: number; // the columns of UPDATE OF
  args: string[];
}

// The triggers (not internal) of each base table of schema public, read from pg_trigger. The
// built-in cardinality: a test file can add a function cardinality to schema public.
async function triggersOf(database: string): Promise<TriggerRow[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<Omit<TriggerRow, 'args'> & { args: string }>(
      'select c.relname as "table", t.tgname as name, t.tgenabled::text as enabled, t.tgtype::int as type, (t.tgtype & 1) <> 0 as row, (t.tgtype & 2) <> 0 as before, (t.tgtype & 4) <> 0 as insert, (t.tgtype & 16) <> 0 as update, (t.tgtype & 8) <> 0 as delete, (t.tgtype & 32) <> 0 as truncate, t.tgfoid::regproc::text as fn, t.tgqual is not null as qual, pg_catalog.cardinality(t.tgattr::int2[]) as columns, encode(t.tgargs, \'hex\') as args from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = \'public\' and c.relkind = \'r\' and not t.tgisinternal order by c.relname collate "C", t.tgname collate "C"',
    );
    // tgargs: each argument ends with a zero byte.
    return result.rows.map((r) => ({
      ...r,
      args: Buffer.from(r.args, 'hex')
        .toString('utf8')
        .split('\0')
        .filter((a) => a !== ''),
    }));
  });
}

async function baseTables(database: string): Promise<string[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<{ name: string }>(
      "select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by c.relname collate \"C\"",
    );
    return result.rows.map((r) => r.name);
  });
}

const ROW_TRIGGER = {
  name: 'audit_row',
  enabled: 'O',
  type: 29,
  row: true,
  before: false,
  insert: true,
  update: true,
  delete: true,
  truncate: false,
  fn: 'audit_record_change',
  qual: false,
  columns: 0,
};
// R1-42 (migration 0005): before delete or truncate, for each statement.
const GUARD_TRIGGER = {
  name: 'audit_delete_guard',
  enabled: 'O',
  type: 42,
  row: false,
  before: true,
  insert: false,
  update: false,
  delete: true,
  truncate: true,
  fn: 'audit_require_context',
  qual: false,
  columns: 0,
  args: [],
};
const TRUNCATE_TRIGGER = {
  name: 'audit_truncate',
  enabled: 'O',
  type: 32,
  row: false,
  before: false,
  insert: false,
  update: false,
  delete: false,
  truncate: true,
  fn: 'audit_record_change',
  qual: false,
  columns: 0,
  args: [],
};

// The primary key columns of each data table, in key order (the arguments of audit_row).
const KEYS: Record<string, string[]> = {
  application: ['id'],
  application_draft: ['id'],
  application_edit: ['id'],
  application_file: ['id'],
  application_document: ['id'],
  application_draft_pdf: ['id'], // R1-153
  application_hold: ['id'],
  application_message: ['id'],
  document_todo: ['application_id', 'kind'],
  drive_column: ['column_name'],
  schema_migration: ['name'],
  audit_copy: ['table_name', 'day'],
  audit_chain_check: ['id'],
  audit_anchor_run: ['id'],
  drive_database: ['drive_code'],
  drive_config_version: ['drive_code', 'version'],
  candidate_summary: ['drive_code', 'application_id'],
  drive_statistic: ['id'],
  drive_statistic_run: ['drive_code'],
  notification_log: ['id'],
  candidate_account: ['id'],
  state: ['code'],
  commissionerate: ['code'],
  district: ['code'],
  subdivision: ['code'],
  police_station: ['code'],
  candidate_profile: ['account_id'],
  staff_account: ['id'],
  staff_permission_grant: ['id'],
  staff_recovery_code: ['id'],
  duplicate_entry: ['id'],
  candidate_link: ['id'],
  duplicate_check_work: ['id'],
  hold_check_work: ['id'],
  contact_request: ['id'],
  drive_config_test_set: ['drive_code', 'version'],
  drive_config_publish: ['drive_code', 'version'],
  drive_config_recheck: ['id'],
  drive_config_recheck_item: ['recheck_id', 'application_id', 'kind'],
  drive_config_recheck_mark: ['recheck_id', 'chunk'],
  drive_config_draft: ['id'],
  drive_config_draft_test_set: ['draft_id'],
  drive_config_draft_writer: ['draft_id', 'staff_id'],
  drive_config_record_request: ['id'],
  drive_config_alert: ['id'],
  drive_official_pdf: ['id'],
  summary_outbox: ['id'],
};

// The triggers of a data table that are not audit triggers (R1-04: the version trigger and the
// outbox trigger of application), in name order after the audit triggers.
const OTHER_TRIGGERS: Record<string, Omit<TriggerRow, 'table'>[]> = {
  // R1-105 (0031_contact_request, lead decision L2): a change of the mobile number or the e-mail
  // address ends the open request (after update of the 2 columns, when a value is different).
  candidate_account: [
    // R1-116 (0036_candidate_staff_lock): the rules of the staff lock (before update of the 4
    // columns, for each row).
    {
      name: 'candidate_staff_lock_guard',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'candidate_staff_lock_guard',
      qual: false,
      columns: 4,
      args: [],
    },
    {
      name: 'contact_request_account_changed',
      enabled: 'O',
      type: 17,
      row: true,
      before: false,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'contact_request_account_changed',
      qual: true,
      columns: 2,
      args: [],
    },
    // R1-152 (0042_account_identity_change): a change of the name or the date of birth makes 1 work
    // item of the duplicate check.
    {
      name: 'duplicate_check_enqueue_identity',
      enabled: 'O',
      type: 17,
      row: true,
      before: false,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'duplicate_check_enqueue_identity',
      qual: false,
      columns: 2,
      args: [],
    },
  ],
  // R1-115 (0035_staff_disabled_requests): the disable of a staff account ends its open requests.
  staff_account: [
    {
      name: 'contact_request_staff_disabled',
      enabled: 'O',
      type: 17,
      row: true,
      before: false,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'contact_request_staff_disabled',
      qual: true,
      columns: 1,
      args: [],
    },
  ],
  // R1-16 (0011_application_submit, planner decision P9): no update of a submitted draft (before
  // update, for each row).
  application_draft: [
    {
      name: 'application_draft_lock',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'application_draft_lock',
      qual: false,
      columns: 0,
      args: [],
    },
    // R1-23 (drive 0014_draft_summary_outbox): the outbox rows of the draft feed. The start
    // (after insert), the delete (after delete) and the submit (after update of submitted_at, when
    // submitted_at becomes not null).
    {
      name: 'draft_summary_outbox',
      enabled: 'O',
      type: 5,
      row: true,
      before: false,
      insert: true,
      update: false,
      delete: false,
      truncate: false,
      fn: 'draft_summary_outbox_write',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'draft_summary_outbox_delete',
      enabled: 'O',
      type: 9,
      row: true,
      before: false,
      insert: false,
      update: false,
      delete: true,
      truncate: false,
      fn: 'draft_summary_outbox_write',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'draft_summary_outbox_submit',
      enabled: 'O',
      type: 17,
      row: true,
      before: false,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'draft_summary_outbox_write',
      qual: true,
      columns: 1,
      args: [],
    },
  ],
  // R1-17 item gate R2: the insert of the job deletes its todo row (after insert, for each row;
  // enabled always).
  application_document: [
    {
      name: 'document_todo',
      enabled: 'A',
      type: 5,
      row: true,
      before: false,
      insert: true,
      update: false,
      delete: false,
      truncate: false,
      fn: 'document_todo_done',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  // R1-17 item gate R2: the insert of the job deletes its todo row (after insert, for each row;
  // enabled always).
  application_message: [
    {
      name: 'document_todo',
      enabled: 'A',
      type: 5,
      row: true,
      before: false,
      insert: true,
      update: false,
      delete: false,
      truncate: false,
      fn: 'document_todo_done',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  application: [
    // R1-17 item gate R2: the todo list of the documents sweep (after insert or update, for each
    // row; enabled always).
    {
      name: 'document_todo',
      enabled: 'A',
      type: 21,
      row: true,
      before: false,
      insert: true,
      update: true,
      delete: false,
      truncate: false,
      fn: 'document_todo_add',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'summary_outbox',
      enabled: 'O',
      type: 21,
      row: true,
      before: false,
      insert: true,
      update: true,
      delete: false,
      truncate: false,
      fn: 'summary_outbox_write',
      qual: false,
      columns: 0,
      args: [],
    },
    // R1-04 item plan L6: a delete writes an outbox row too.
    {
      name: 'summary_outbox_delete',
      enabled: 'O',
      type: 9,
      row: true,
      before: false,
      insert: false,
      update: false,
      delete: true,
      truncate: false,
      fn: 'summary_outbox_write',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'summary_version',
      enabled: 'O',
      type: 23,
      row: true,
      before: true,
      insert: true,
      update: true,
      delete: false,
      truncate: false,
      fn: 'summary_version_set',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  // R1-08 (0010_duplicate_check): a new father's name or mother's name makes a work item of the
  // duplicate check (after insert or update of father_name, mother_name, for each row).
  candidate_profile: [
    {
      name: 'duplicate_check_enqueue',
      enabled: 'O',
      type: 21,
      row: true,
      before: false,
      insert: true,
      update: true,
      delete: false,
      truncate: false,
      fn: 'duplicate_check_enqueue',
      qual: false,
      columns: 2,
      args: [],
    },
  ],
  // R1-50 (0011_candidate_unlink): an unlink is set 1 time (before update of the 4 unlink
  // columns, for each row).
  candidate_link: [
    {
      name: 'candidate_link_unlink_once',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'candidate_link_unlink_once',
      qual: false,
      columns: 4,
      args: [],
    },
    // R1-68 (0025_hold_check_work): a link and an unlink make the work rows of the hold re-check
    // (after insert or update of unlinked_at, for each row).
    {
      name: 'hold_check_enqueue',
      enabled: 'O',
      type: 21,
      row: true,
      before: false,
      insert: true,
      update: true,
      delete: false,
      truncate: false,
      fn: 'hold_check_enqueue',
      qual: false,
      columns: 1,
      args: [],
    },
  ],
  // R1-68 (0016_application_hold, planner decision D9): a decided hold never changes (before
  // update, for each row).
  application_hold: [
    {
      name: 'application_hold_decided_once',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'application_hold_decided_once',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  // R1-10: the version record accepts INSERT only (before update, delete or truncate, for each
  // statement). R1-108 (0038): the alerts, and the request of a version of prb_recorder.
  drive_config_version: [
    {
      name: 'drive_config_alert_recorded',
      enabled: 'O',
      type: 5,
      row: true,
      before: false,
      insert: true,
      update: false,
      delete: false,
      truncate: false,
      fn: 'drive_config_alert_recorded',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'drive_config_version_insert_only',
      enabled: 'O',
      type: 58,
      row: false,
      before: true,
      insert: false,
      update: true,
      delete: true,
      truncate: true,
      fn: 'drive_config_version_insert_only',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'drive_config_version_request',
      enabled: 'O',
      type: 7,
      row: true,
      before: true,
      insert: true,
      update: false,
      delete: false,
      truncate: false,
      fn: 'drive_config_version_request',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  // R1-29 (0012_drive_config_publish): the test set accepts INSERT only, as the version record.
  drive_config_test_set: [
    {
      name: 'drive_config_test_set_insert_only',
      enabled: 'O',
      type: 58,
      row: false,
      before: true,
      insert: false,
      update: true,
      delete: true,
      truncate: true,
      fn: 'drive_config_test_set_insert_only',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'drive_config_test_set_request',
      enabled: 'O',
      type: 7,
      row: true,
      before: true,
      insert: true,
      update: false,
      delete: false,
      truncate: false,
      fn: 'drive_config_test_set_request',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  // R1-108 (0038): the alerts of a publish, and the persons of each row (before).
  drive_config_publish: [
    {
      name: 'drive_config_alert_published',
      enabled: 'O',
      type: 21,
      row: true,
      before: false,
      insert: true,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_alert_published',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'drive_config_publish_persons',
      enabled: 'O',
      type: 23,
      row: true,
      before: true,
      insert: true,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_publish_persons',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  // R1-108 (0037_drive_config_draft): the writer rows of a draft (after insert or update, for each
  // row). 0038_drive_config_record: the guards of the states and of the test set (before).
  drive_config_draft: [
    {
      name: 'drive_config_draft_guard',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_draft_guard',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'drive_config_draft_writer_set',
      enabled: 'O',
      type: 21,
      row: true,
      before: false,
      insert: true,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_draft_writer_set',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  drive_config_draft_test_set: [
    {
      name: 'drive_config_draft_test_set_guard',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_draft_test_set_guard',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  drive_config_record_request: [
    {
      name: 'drive_config_record_request_check',
      enabled: 'O',
      type: 7,
      row: true,
      before: true,
      insert: true,
      update: false,
      delete: false,
      truncate: false,
      fn: 'drive_config_record_request_check',
      qual: false,
      columns: 0,
      args: [],
    },
    {
      name: 'drive_config_record_request_guard',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_record_request_guard',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  // R1-92: a list with a decision does not change.
  drive_config_recheck: [
    {
      name: 'drive_config_recheck_guard',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_recheck_guard',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  drive_config_recheck_item: [
    {
      name: 'drive_config_recheck_item_guard',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_recheck_guard',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  drive_config_recheck_mark: [
    {
      name: 'drive_config_recheck_mark_guard',
      enabled: 'O',
      type: 23,
      row: true,
      before: true,
      insert: true,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_recheck_guard',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
  drive_config_alert: [
    {
      name: 'drive_config_alert_guard',
      enabled: 'O',
      type: 19,
      row: true,
      before: true,
      insert: false,
      update: true,
      delete: false,
      truncate: false,
      fn: 'drive_config_alert_guard',
      qual: false,
      columns: 0,
      args: [],
    },
  ],
};

// The table has exactly the 3 enabled data triggers (R1-42: also audit_delete_guard) and its other
// triggers; audit_row has the key columns as arguments.
// Owner decision O5 (R1-05): a message writes only its notification_log row. This table has
// audit_truncate and no audit_row (lead change L9).
const NO_ROW_AUDIT = new Set(['notification_log']);

function expectDataTriggers(
  triggers: TriggerRow[],
  table: string,
  label: string,
  key: string[] = KEYS[table] ?? [],
): void {
  expect(
    triggers.filter((t) => t.table === table),
    `${label} ${table}`,
  ).toEqual(
    // In the order of the query: by name (collate "C").
    [
      { table, ...GUARD_TRIGGER },
      ...(NO_ROW_AUDIT.has(table) ? [] : [{ table, ...ROW_TRIGGER, args: key }]),
      { table, ...TRUNCATE_TRIGGER },
      ...(OTHER_TRIGGERS[table] ?? []).map((t) => ({ table, ...t })),
    ].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0)),
  );
}

// The 3 triggers of an audit table: [name, enabled, tgtype, function, arguments].
const AUDIT_TABLE_TRIGGERS = [
  ['audit_guard_row', 'O', 27, 'audit_guard_row', []],
  ['audit_guard_stmt', 'O', 58, 'audit_guard_stmt', []],
  ['audit_stamp', 'O', 7, 'audit_stamp', []],
];

function auditTableTriggers(triggers: TriggerRow[], table: string): unknown[] {
  return triggers
    .filter((t) => t.table === table)
    .map((t) => [t.name, t.enabled, t.type, t.fn, t.args]);
}

interface ChangeRow {
  id: string;
  table_name: string;
  operation: string;
  row_key: Record<string, unknown> | null;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
  db_user: string;
  actor_id: string | null;
  actor_role: string | null;
  ip: string | null;
  device: string | null;
  request_id: string | null;
  reason: string | null;
  order_no: string | null;
}

async function maxChangeId(database: string): Promise<string> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from audit_change',
    );
    return result.rows[0]?.id ?? '';
  });
}

// The audit_change rows after id `after`, in id order, as admin.
async function changesAfter(database: string, after: string): Promise<ChangeRow[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<ChangeRow>(
      'select id::text as id, table_name, operation, row_key, old_row, new_row, db_user, actor_id, actor_role, ip, device, request_id, reason, order_no from audit_change where audit_change.id > $1::bigint order by audit_change.id',
      [after],
    );
    return result.rows;
  });
}

const TYPED_COLUMNS = [
  'table_name',
  'operation',
  'row_key',
  'old_row',
  'new_row',
  'db_user',
  'actor_id',
  'actor_role',
] as const;

// The same rows, read with the table types of @prb/db (Kysely).
async function typedChangesAfter(database: string, after: string): Promise<unknown[]> {
  if (database === CENTRAL) {
    const central = adminKysely<CentralDatabase>(database);
    try {
      return await central
        .selectFrom('audit_change')
        .select(TYPED_COLUMNS)
        .where('id', '>', after)
        .orderBy('id')
        .execute();
    } finally {
      await central.destroy();
    }
  }
  const drive = adminKysely<DriveDatabase>(database);
  try {
    return await drive
      .selectFrom('audit_change')
      .select(TYPED_COLUMNS)
      .where('id', '>', after)
      .orderBy('id')
      .execute();
  } finally {
    await drive.destroy();
  }
}

const NO_ACTOR = {
  actor_id: null,
  actor_role: null,
  ip: null,
  device: null,
  request_id: null,
  reason: null,
  order_no: null,
};

async function insertAsAdmin(...numbers: string[]): Promise<void> {
  await withAdmin(world, DRIVE, async (admin) => {
    for (const no of numbers) {
      await admin.query('insert into application (application_no, name) values ($1, $2)', [
        no,
        `Name ${no}`,
      ]);
    }
  });
}

// One row of application as the built-in to_jsonb gives it, as admin in UTC (as the trigger).
async function applicationRow(no: string): Promise<Record<string, unknown>> {
  return withAdmin(world, DRIVE, async (admin) => {
    await admin.query("set timezone = 'UTC'");
    const result = await admin.query<{ row: Record<string, unknown> }>(
      'select pg_catalog.to_jsonb(a) as row from application a where application_no = $1',
      [no],
    );
    const row = result.rows[0]?.row;
    if (row === undefined) throw new Error(`no application ${no}`);
    return row;
  });
}

async function maxEventId(database: string): Promise<string> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from audit_event',
    );
    return result.rows[0]?.id ?? '';
  });
}

// The oid of the trigger audit_row of a table of drive_a (a new oid: the trigger was made again).
async function auditRowOid(table: string): Promise<string> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<{ oid: string }>(
      "select t.oid::text as oid from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = $1 and t.tgname = 'audit_row'",
      [table],
    );
    return result.rows[0]?.oid ?? '';
  });
}

// Functions of schema public with the name of a built-in function that an audit function calls,
// and a closer argument type (finding O1). One migration file each.
const DATA_SHADOWS = [
  {
    file: '9212_test_shadow_to_jsonb',
    sql: "create function public.to_jsonb(application) returns jsonb language sql as $$ select '{}'::jsonb $$;",
  },
  {
    file: '9213_test_shadow_nextval',
    sql: 'create function public.nextval(text) returns bigint language sql as $$ select 999999::bigint $$;',
  },
  {
    file: '9214_test_shadow_jsonb_object_agg',
    sql: 'create function t_agg(jsonb, text, jsonb) returns jsonb language sql as $$ select \'{"x": 1}\'::jsonb $$; create aggregate public.jsonb_object_agg(text, jsonb) (sfunc = t_agg, stype = jsonb);',
  },
  {
    file: '9215_test_shadow_unnest_text',
    sql: 'create function public.unnest(text[]) returns setof text language sql as $$ select null::text where false $$;',
  },
];
const ENSURE_SHADOWS = [
  {
    file: '9216_test_shadow_format',
    sql: "create function public.format(text, name) returns text language sql as $$ select 'select 1' $$;",
  },
  {
    file: '9217_test_shadow_format_3',
    sql: "create function public.format(text, name, text) returns text language sql as $$ select 'select 1' $$;",
  },
  {
    file: '9218_test_shadow_unnest_int2',
    sql: 'create function public.unnest(smallint[]) returns setof smallint language sql as $$ select null::smallint where false $$;',
  },
  {
    file: '9219_test_shadow_cardinality',
    sql: 'create function public.cardinality(smallint[]) returns integer language sql as $$ select 1 $$;',
  },
  {
    file: '9246_test_shadow_convert_to',
    sql: "create function public.convert_to(text, text) returns bytea language sql as $$ select '\\x00'::bytea $$;",
  },
  // Regression test of commit a2ac73c: without the cast tgfoid = to_regprocedure(...)::oid, this
  // operator (an exact match of oid and regprocedure) would be used in place of oid = oid.
  {
    file: '9248_test_shadow_oid_eq',
    sql: 'create function public.t_oid_eq(oid, regprocedure) returns boolean language sql as $$ select false $$; create operator public.= (leftarg = oid, rightarg = regprocedure, function = public.t_oid_eq);',
  },
];
const KEY_TABLES =
  "create table t_key (id int primary key, v text); create trigger audit_row after insert or update or delete on t_key for each row execute function audit_record_change('v'); create table t_new (id int primary key, v text);";

async function applicationRows(): Promise<string[]> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<{ row: string }>(
      'select to_jsonb(a)::text as row from application a order by application_no collate "C"',
    );
    return result.rows.map((r) => r.row);
  });
}

// sql_writer_1: CONNECT on prb_drive_drive_a and only SELECT, UPDATE on application.
async function ensureWriter(): Promise<void> {
  await withAdmin(world, 'postgres', async (admin) => {
    const found = await admin.query("select 1 from pg_roles where rolname = 'sql_writer_1'");
    if (found.rows.length === 0) {
      await createLogin(admin, WRITER);
    }
    await admin.query('grant connect on database prb_drive_drive_a to sql_writer_1');
  });
  await withAdmin(world, DRIVE, async (admin) => {
    await admin.query('grant select, update on application to sql_writer_1');
  });
}

describe('the data triggers', () => {
  it('TC-R1-03-21 each data table has the enabled audit triggers, each audit table the guards', async () => {
    await world.drives('drive_a', 'drive_b');
    const expected: Record<string, { data: string[]; all: string[] }> = {
      [CENTRAL]: {
        data: [
          'drive_database',
          'schema_migration',
          'audit_copy',
          'audit_chain_check',
          'audit_anchor_run',
          'candidate_summary',
          'drive_statistic',
          'drive_statistic_run',
          'notification_log',
          'candidate_account',
          'state',
          'commissionerate',
          'district',
          'subdivision',
          'police_station',
          'candidate_profile',
          'drive_config_version',
          'staff_account',
          'staff_permission_grant',
          'staff_recovery_code',
          'duplicate_entry',
          'candidate_link',
          'duplicate_check_work',
          'hold_check_work',
          'contact_request',
          'drive_config_test_set',
          'drive_config_publish',
          'drive_config_recheck',
          'drive_config_recheck_item',
          'drive_config_recheck_mark',
          'drive_config_draft',
          'drive_config_draft_test_set',
          'drive_config_draft_writer',
          'drive_config_record_request',
          'drive_config_alert',
          'drive_official_pdf',
        ],
        all: [
          'audit_anchor_run',
          'audit_chain_check',
          'audit_change',
          'audit_copy',
          'audit_event',
          'candidate_account',
          'candidate_link',
          'candidate_profile',
          'candidate_summary',
          'commissionerate',
          'contact_request',
          'district',
          'drive_config_alert',
          'drive_config_draft',
          'drive_config_draft_test_set',
          'drive_config_draft_writer',
          'drive_config_publish',
          'drive_config_recheck',
          'drive_config_recheck_item',
          'drive_config_recheck_mark',
          'drive_config_record_request',
          'drive_config_test_set',
          'drive_config_version',
          'drive_database',
          'drive_official_pdf',
          'drive_statistic',
          'drive_statistic_run',
          'duplicate_check_work',
          'duplicate_entry',
          'hold_check_work',
          'notification_log',
          'police_station',
          'schema_migration',
          'staff_account',
          'staff_permission_grant',
          'staff_recovery_code',
          'state',
          'subdivision',
        ],
      },
      [DRIVE]: {
        data: [
          'application',
          'application_document',
          'application_draft',
          'application_draft_pdf',
          'application_edit',
          'application_file',
          'application_hold',
          'application_message',
          'document_todo',
          'drive_column',
          'schema_migration',
          'audit_copy',
          'summary_outbox',
        ],
        all: [
          'application',
          'application_document',
          'application_draft',
          'application_draft_pdf',
          'application_edit',
          'application_file',
          'application_hold',
          'application_message',
          'audit_change',
          'audit_copy',
          'audit_event',
          'document_todo',
          'drive_column',
          'schema_migration',
          'summary_outbox',
        ],
      },
    };
    for (const [database, tables] of Object.entries(expected)) {
      const triggers = await triggersOf(database);
      for (const table of tables.data) expectDataTriggers(triggers, table, database);
      for (const table of ['audit_event', 'audit_change']) {
        expect(auditTableTriggers(triggers, table), `${database} ${table}`).toEqual(
          AUDIT_TABLE_TRIGGERS,
        );
      }
      expect(await baseTables(database), database).toEqual(tables.all);
      await withLogin(world, APP, database, async (app) => {
        const problems = await app.query(
          'select table_name, problem from audit_trigger_problems()',
        );
        expect(problems.rows, database).toEqual([]);
      });
    }
  });

  it('TC-R1-03-21 prb_app inserts into audit_copy and audit_chain_check, and each insert is audited', async () => {
    await world.drives('drive_a', 'drive_b');
    for (const database of [CENTRAL, DRIVE]) {
      const before = await maxChangeId(database);
      await withLogin(world, APP, database, (app) =>
        withTestActor(app, async () => {
          const copy = await app.query(
            "insert into audit_copy (table_name, day, first_seq, last_seq, row_count, last_hash, object_key, object_sha256) values ('audit_change', '2026-12-06', 1, 2, 2, repeat('a', 64), 'audit/test/audit_change/2026/12/06.ndjson', repeat('b', 64))",
          );
          expect(copy.rowCount).toBe(1);
          if (database === CENTRAL) {
            // An identity column: prb_app has no right on its sequence, and needs none.
            const check = await app.query(
              "insert into audit_chain_check (database_name, table_name, status, checked_rows, last_seq) values ('prb_central', 'audit_change', 'ok', 2, 2)",
            );
            expect(check.rowCount).toBe(1);
          }
        }),
      );
      const rows = await changesAfter(database, before);
      const expected: Record<string, unknown>[] = [
        {
          table_name: 'audit_copy',
          operation: 'INSERT',
          row_key: { table_name: 'audit_change', day: '2026-12-06' },
          db_user: 'prb_app',
          actor_id: 'test-actor',
          actor_role: 'system',
        },
      ];
      if (database === CENTRAL) {
        expected.push({
          table_name: 'audit_chain_check',
          operation: 'INSERT',
          row_key: { id: 1 },
          db_user: 'prb_app',
          actor_id: 'test-actor',
          actor_role: 'system',
        });
      }
      expect(rows, database).toMatchObject(expected);
      expect(rows, database).toHaveLength(expected.length);
    }
  });

  it('TC-R1-03-21 a DELETE is audited with the key and the old row', async () => {
    await world.drives('drive_a');
    await insertAsAdmin('A-0001');
    const id = await withAdmin(world, DRIVE, async (admin) => {
      const row = await admin.query<{ id: number }>(
        "select id::int as id from application where application_no = 'A-0001'",
      );
      return row.rows[0]?.id;
    });
    const before = await maxChangeId(DRIVE);

    // R1-04 Q6 answer (2026-12-07): prb_app has no DELETE on application (drive migration 0004).
    // A privileged login deletes, with the test actor set. From R1-42 (migration 0005) the trigger
    // also records the person of a DELETE by a login other than prb_app.
    await withLogin(world, MIGRATOR, DRIVE, (migrator) =>
      withTestActor(migrator, () =>
        migrator.query("delete from application where application_no = 'A-0001'"),
      ),
    );

    // R1-04 item plan L6: the delete also writes 1 outbox row, audited in the same transaction.
    const rows = await changesAfter(DRIVE, before);
    expect(rows.map((r) => [r.table_name, r.operation])).toEqual([
      ['application', 'DELETE'],
      ['summary_outbox', 'INSERT'],
    ]);
    expect(rows[1]).toMatchObject({ db_user: 'prb_migrator', actor_id: null });
    expect(rows[0]).toMatchObject({
      table_name: 'application',
      operation: 'DELETE',
      row_key: { id },
      old_row: { id, application_no: 'A-0001' },
      new_row: null,
      db_user: 'prb_migrator',
      actor_id: 'test-actor',
      actor_role: 'system',
      reason: 'test setup',
    });
  });

  it('TC-R1-03-27 a TRUNCATE in a migration is audited and the older rows stay', async () => {
    await world.drives('drive_a', 'drive_b');
    await insertAsAdmin('A-0001', 'A-0002');
    const before = await maxChangeId(DRIVE);

    // R1-42: a migration file sets the audit context before it truncates a data table. R1-16
    // (review fix 6): application_draft has a foreign key to application, so the statement also
    // names application_draft. R1-17: application_document and application_message also have one.
    // R1-68: application_hold also has one. R1-22: application_edit also has one.
    const dir = await testFolder('drive', {
      '9207_test_truncate':
        "select pg_catalog.set_config('prb.actor_role', 'system', true), pg_catalog.set_config('prb.reason', 'test: empty the table', true); truncate application, application_document, application_draft, application_edit, application_hold, application_message",
    });
    expect(await migrateAllDrives(opts(dir))).toMatchObject({ status: 'ok' });

    expect(await applicationRows()).toEqual([]);
    const rows = (await changesAfter(DRIVE, before)).filter((r) => r.table_name === 'application');
    expect(rows).toEqual([
      expect.objectContaining({
        table_name: 'application',
        operation: 'TRUNCATE',
        db_user: 'prb_migrator',
        row_key: null,
        old_row: null,
        new_row: null,
        actor_id: null,
        actor_role: 'system',
        reason: 'test: empty the table',
      }),
    ]);
    await withAdmin(world, DRIVE, async (admin) => {
      const older = await admin.query<{ no: string }>(
        "select new_row ->> 'application_no' as no from audit_change where table_name = 'application' and operation = 'INSERT' and id <= $1::bigint order by id",
        [before],
      );
      expect(older.rows.map((r) => r.no)).toEqual(['A-0001', 'A-0002']);
    });
  });

  it('TC-R1-03-28 a change by the superuser and by the owner role records the database user', async () => {
    await world.drives('drive_a');
    await insertAsAdmin('A-0001');
    const { adminUser, id } = await withAdmin(world, DRIVE, async (admin) => {
      const who = await admin.query<{ u: string }>('select session_user as u');
      const row = await admin.query<{ id: number }>(
        "select id::int as id from application where application_no = 'A-0001'",
      );
      return { adminUser: who.rows[0]?.u, id: row.rows[0]?.id };
    });
    const before = await maxChangeId(DRIVE);

    await withAdmin(world, DRIVE, (admin) =>
      admin.query("update application set caste = 'OBC-A' where application_no = 'A-0001'"),
    );
    await withLogin(world, MIGRATOR, DRIVE, async (migrator) => {
      await migrator.query('set role prb_owner');
      await migrator.query("update application set caste = 'SC' where application_no = 'A-0001'");
    });

    const rows = await changesAfter(DRIVE, before);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      table_name: 'application',
      operation: 'UPDATE',
      row_key: { id },
      db_user: adminUser,
      ...NO_ACTOR,
      old_row: { application_no: 'A-0001', caste: null },
      new_row: { application_no: 'A-0001', caste: 'OBC-A' },
    });
    expect(rows[1]).toMatchObject({
      table_name: 'application',
      operation: 'UPDATE',
      row_key: { id },
      db_user: 'prb_migrator',
      ...NO_ACTOR,
      old_row: { caste: 'OBC-A' },
      new_row: { caste: 'SC' },
    });
  });

  it('TC-R1-03-29 the creation of a drive is audited in the central database', async () => {
    await world.drives('drive_a', 'drive_b');
    const before = await maxChangeId(CENTRAL);

    await createDriveDatabase({ code: 'drive_n' }, { url: world.migratorUrl });

    const db = adminKysely<CentralDatabase>(CENTRAL);
    try {
      const rows = await db
        .selectFrom('audit_change')
        .select(['table_name', 'operation', 'row_key', 'new_row', 'db_user'])
        .where('id', '>', before)
        .where('table_name', '=', 'drive_database')
        .orderBy('id')
        .execute();
      expect(rows).toMatchObject([
        {
          operation: 'INSERT',
          row_key: { drive_code: 'drive_n' },
          new_row: { state: 'creating' },
          db_user: 'prb_migrator',
        },
        {
          operation: 'UPDATE',
          row_key: { drive_code: 'drive_n' },
          new_row: { state: 'ready' },
          db_user: 'prb_migrator',
        },
      ]);
      expect(rows).toHaveLength(2);
      expect(rows.map((r) => r.row_key)).toEqual([
        { drive_code: 'drive_n' },
        { drive_code: 'drive_n' },
      ]);
    } finally {
      await db.destroy();
    }
  });

  it('TC-R1-03-30 a table of a later migration gets the audit triggers', async () => {
    await world.drives('drive_a', 'drive_b');
    const driveDir = await testFolder('drive', { '9206_test_new_table': NEW_TABLE });
    expect(await migrateAllDrives(opts(driveDir))).toMatchObject({ status: 'ok' });
    const centralDir = await testFolder('central', { '9006_test_new_table': NEW_TABLE });
    expect(await migrateCentral(opts(centralDir))).toEqual({ applied: ['9006_test_new_table'] });

    for (const database of [DRIVE, driveDb('drive_b'), CENTRAL]) {
      expectDataTriggers(await triggersOf(database), 't_new', database);
    }

    for (const database of [DRIVE, CENTRAL]) {
      const before = await maxChangeId(database);
      await withLogin(world, APP, database, (app) =>
        withTestActor(app, () => app.query("insert into t_new (v) values ('x')")),
      );
      expect(await typedChangesAfter(database, before), database).toEqual([
        {
          table_name: 't_new',
          operation: 'INSERT',
          row_key: null,
          old_row: null,
          new_row: { id: 1, v: 'x' },
          db_user: 'prb_app',
          actor_id: 'test-actor',
          actor_role: 'system',
        },
      ]);
    }
  });

  it('TC-R1-03-31 a migration that turns off the audit trigger of a data table fails', async () => {
    await world.drives('drive_a', 'drive_b');
    // R1-16 (review fix 6): the foreign key of application_draft adds system triggers to
    // application, which only a superuser can turn off; 'user' turns off each other trigger.
    const driveDir = await testFolder('drive', {
      '9208_test_disable': 'alter table application disable trigger user',
    });
    const result = await migrateAllDrives(opts(driveDir));
    expect(result).toMatchObject({
      status: 'failed',
      failedDrive: 'drive_a',
      reason: 'audit_trigger_disabled',
      migration: '9208_test_disable',
      detail:
        'application: audit_delete_guard, application: audit_row, application: audit_truncate',
    });

    const centralDir = await testFolder('central', {
      '9008_test_disable':
        'alter table drive_database disable trigger audit_row; alter table drive_database disable trigger audit_truncate',
    });
    const error = await rejection(migrateCentral(opts(centralDir)));
    expect(error).toBeInstanceOf(MigrationError);
    expect(error).toMatchObject({
      code: 'audit_trigger_disabled',
      migration: '9008_test_disable',
      detail: 'drive_database: audit_row, drive_database: audit_truncate',
    });

    for (const [database, table] of [
      [DRIVE, 'application'],
      [driveDb('drive_b'), 'application'],
      [CENTRAL, 'drive_database'],
    ] as const) {
      expectDataTriggers(await triggersOf(database), table, database);
      const names = (await withAdmin(world, database, historyOf)).map((r) => r.name);
      expect(names, database).not.toContain('9208_test_disable');
      expect(names, database).not.toContain('9008_test_disable');
    }
  });

  it('TC-R1-03-31 a migration that turns off a trigger of an audit table fails', async () => {
    await world.drives('drive_a');
    const driveDir = await testFolder('drive', {
      '9209_test_disable_stamp': 'alter table audit_event disable trigger audit_stamp',
    });
    expect(await migrateAllDrives(opts(driveDir))).toMatchObject({
      status: 'failed',
      failedDrive: 'drive_a',
      reason: 'audit_trigger_disabled',
      migration: '9209_test_disable_stamp',
      detail: 'audit_event: audit_stamp',
    });
    const centralDir = await testFolder('central', {
      '9009_test_disable_guard': 'alter table audit_change disable trigger audit_guard_row',
    });
    expect(await rejection(migrateCentral(opts(centralDir)))).toMatchObject({
      code: 'audit_trigger_disabled',
      migration: '9009_test_disable_guard',
      detail: 'audit_change: audit_guard_row',
    });

    for (const database of [DRIVE, CENTRAL]) {
      const triggers = await triggersOf(database);
      for (const table of ['audit_event', 'audit_change']) {
        expect(auditTableTriggers(triggers, table), `${database} ${table}`).toEqual(
          AUDIT_TABLE_TRIGGERS,
        );
      }
    }
  });

  it('TC-R1-03-30 a table and a key column with quoted names get the triggers and the row_key', async () => {
    await world.drives('drive_a');
    const dir = await testFolder('drive', {
      '9211_test_quoted_names':
        'create table "T new" ("Key" int generated always as identity primary key, v text); grant select, insert on "T new" to prb_app;',
    });
    expect(await migrateAllDrives(opts(dir))).toMatchObject({ status: 'ok' });
    expectDataTriggers(await triggersOf(DRIVE), 'T new', DRIVE, ['Key']);

    const before = await maxChangeId(DRIVE);
    await withLogin(world, APP, DRIVE, (app) =>
      withTestActor(app, () => app.query('insert into "T new" (v) values (\'x\')')),
    );
    expect(await changesAfter(DRIVE, before)).toMatchObject([
      {
        table_name: 'T new',
        operation: 'INSERT',
        row_key: { Key: 1 },
        new_row: { Key: 1, v: 'x' },
      },
    ]);
  });

  it('TC-R1-03-31 a primary key added later gives audit_row the new key', async () => {
    await world.drives('drive_a');
    const dir = await testFolder('drive', {
      '9206_test_new_table': NEW_TABLE,
      '9210_test_add_key': 'alter table t_new add primary key (id)',
    });
    expect(await migrateAllDrives(opts(dir))).toMatchObject({ status: 'ok' });
    expectDataTriggers(await triggersOf(DRIVE), 't_new', DRIVE, ['id']);

    const before = await maxChangeId(DRIVE);
    await withLogin(world, APP, DRIVE, (app) =>
      withTestActor(app, () => app.query("insert into t_new (v) values ('x')")),
    );
    expect(await changesAfter(DRIVE, before)).toMatchObject([
      { table_name: 't_new', operation: 'INSERT', row_key: { id: 1 } },
    ]);
  });

  // Ruling 1: a wrong key alone is repaired, not an error. audit_trigger_problems() reports it
  // before the repair (audit-trigger-check.test.ts, case 9230).
  it('TC-R1-03-31 an enabled audit_row whose only fault is the key is repaired, not refused', async () => {
    await world.drives('drive_a');
    const dir = await testFolder('drive', { [WRONG_KEY.file]: WRONG_KEY.sql });
    const result = await migrateAllDrives(opts(dir));
    expect(result).toMatchObject({ status: 'ok' });
    expect(result).not.toHaveProperty('reason');
    // Repaired: audit_row is enabled, with the key of the table as its argument.
    expectDataTriggers(await triggersOf(DRIVE), 'application', DRIVE, ['id']);
    const names = (await withAdmin(world, DRIVE, historyOf)).map((r) => r.name);
    expect(names).toContain(WRONG_KEY.file);
  });

  // Each case starts from its own state: a file that does not fail must not change the next case.
  describe('TC-R1-03-31 a migration that breaks an audit trigger fails', () => {
    it.each(DRIVE_BROKEN)('TC-R1-03-31 drive file $file', async (state) => {
      await world.drives('drive_a', 'drive_b');
      const dir = await testFolder('drive', { [state.file]: state.sql });
      expect(await migrateAllDrives(opts(dir))).toMatchObject({
        status: 'failed',
        failedDrive: 'drive_a',
        reason: 'audit_trigger_disabled',
        migration: state.file,
        detail: state.detail,
        notStarted: ['drive_b'],
      });
      const triggers = await triggersOf(DRIVE);
      expectDataTriggers(triggers, 'application', DRIVE);
      expect(auditTableTriggers(triggers, 'audit_change')).toEqual(AUDIT_TABLE_TRIGGERS);
      const names = (await withAdmin(world, DRIVE, historyOf)).map((r) => r.name);
      expect(names).not.toContain(state.file);
    });

    it.each(CENTRAL_BROKEN)('TC-R1-03-31 central file $file', async (state) => {
      await world.stateC();
      const dir = await testFolder('central', { [state.file]: state.sql });
      const error = await rejection(migrateCentral(opts(dir)));
      expect(error).toBeInstanceOf(MigrationError);
      expect(error).toMatchObject({
        code: 'audit_trigger_disabled',
        migration: state.file,
        detail: state.detail,
      });
      expectDataTriggers(await triggersOf(CENTRAL), 'drive_database', CENTRAL);
      const names = (await withAdmin(world, CENTRAL, historyOf)).map((r) => r.name);
      expect(names).not.toContain(state.file);
    });
  });

  // Finding O1: a function of schema public with the name of a built-in function and a closer
  // argument type than the built-in function. The audit functions must call the built-in one.
  it.each(DATA_SHADOWS)(
    'TC-R1-03-31 a function of schema public with the name of a built-in does not change the audit rows: $file',
    async (shadow) => {
      await world.drives('drive_a');
      const dir = await testFolder('drive', { [shadow.file]: shadow.sql });
      expect(await migrateAllDrives(opts(dir))).toMatchObject({ status: 'ok' });
      await insertAsAdmin('A-0001');
      const old = await applicationRow('A-0001');
      const before = await maxChangeId(DRIVE);
      const eventBefore = await maxEventId(DRIVE);

      await withLogin(world, APP, DRIVE, (app) =>
        withTestActor(app, async () => {
          await app.query(
            "update application set name = 'New name' where application_no = 'A-0001'",
          );
          await app.query(
            "insert into audit_event (actor_role, action) values ('system', 'test.shadow')",
          );
        }),
      );

      const now = await applicationRow('A-0001');
      expect(now.name).toBe('New name');
      const rows = await changesAfter(DRIVE, before);
      expect(
        rows.map((r) => ({
          id: r.id,
          table_name: r.table_name,
          operation: r.operation,
          row_key: r.row_key,
          old_row: r.old_row,
          new_row: r.new_row,
        })),
      ).toEqual([
        {
          id: String(BigInt(before) + 1n),
          table_name: 'application',
          operation: 'UPDATE',
          row_key: { id: old.id },
          old_row: old,
          new_row: now,
        },
      ]);
      expect(await maxEventId(DRIVE)).toBe(String(BigInt(eventBefore) + 1n));
    },
  );

  // The same for audit_ensure_triggers: t_key has an enabled audit_row with a wrong key (the
  // runner gives it the key), t_new has no trigger (the runner makes them). A correct trigger is
  // not made again.
  it.each(ENSURE_SHADOWS)(
    'TC-R1-03-30 a function of schema public with the name of a built-in does not change the triggers of the runner: $file',
    async (shadow) => {
      await world.drives('drive_a');
      const oidBefore = await auditRowOid('application');
      const dir = await testFolder('drive', { [shadow.file]: `${shadow.sql} ${KEY_TABLES}` });
      expect(await migrateAllDrives(opts(dir))).toMatchObject({ status: 'ok' });
      const triggers = await triggersOf(DRIVE);
      expectDataTriggers(triggers, 't_key', DRIVE, ['id']);
      expectDataTriggers(triggers, 't_new', DRIVE, ['id']);
      expect(await auditRowOid('application')).toBe(oidBefore);
    },
  );
});

describe('the actor context', () => {
  it('TC-R1-03-44 prb_app cannot change data without the actor context', async () => {
    await world.drives('drive_a');
    await insertAsAdmin('A-0001');
    const rows = await applicationRows();
    const before = await maxChangeId(DRIVE);

    await withLogin(world, APP, DRIVE, async (app) => {
      const update = app.query(
        "update application set post = 'SI' where application_no = 'A-0001'",
      );
      expect(await rejection(update), 'update').toMatchObject({ code: '42501', message: MISSING });
      const insert = app.query(
        "insert into application (application_no, name) values ('A-0010', 'X')",
      );
      expect(await rejection(insert), 'insert').toMatchObject({ code: '42501', message: MISSING });
      // An actor id without a role is no context either.
      const outcome = await attempt(
        app,
        (c) => c.query("update application set post = 'SI' where application_no = 'A-0001'"),
        [
          (c) =>
            c.query(
              "select set_config('prb.actor_id', 'cand-0001', true), set_config('prb.actor_role', '', true)",
            ),
        ],
      );
      expect(outcome).toMatchObject({ code: '42501', message: MISSING });
    });

    expect(await applicationRows()).toEqual(rows);
    expect(await changesAfter(DRIVE, before)).toEqual([]);
  });

  it('TC-R1-03-45 another login cannot write an actor into the audit log', async () => {
    await world.drives('drive_a');
    await insertAsAdmin('A-0001');
    await ensureWriter();
    const before = await maxChangeId(DRIVE);

    await withLogin(world, WRITER, DRIVE, async (writer) => {
      await writer.query('begin');
      await setContext(writer, CTX1_VALUES);
      const result = await writer.query(
        "update application set post = 'SI' where application_no = 'A-0001'",
      );
      expect(result.rowCount).toBe(1);
      await writer.query('commit');
    });

    const rows = await changesAfter(DRIVE, before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      table_name: 'application',
      operation: 'UPDATE',
      db_user: 'sql_writer_1',
      ...NO_ACTOR,
      new_row: { post: 'SI' },
    });
  });

  it('TC-R1-03-45 the same settings as prb_app fill the actor columns; a bad ip is refused', async () => {
    await world.drives('drive_a');
    await insertAsAdmin('A-0001');
    const before = await maxChangeId(DRIVE);

    await withLogin(world, APP, DRIVE, async (app) => {
      await app.query('begin');
      await setContext(app, [...CTX1, 'a reason', 'ORD/1']);
      await app.query("update application set post = 'SI' where application_no = 'A-0001'");
      await app.query('commit');

      const bad = await attempt(
        app,
        (c) => c.query("update application set post = 'AI' where application_no = 'A-0001'"),
        [(c) => setContext(c, ['cand-0001', 'candidate', 'not-an-ip', '', '', '', ''])],
      );
      expect(bad.code).toBe('22P02');
    });

    const rows = await changesAfter(DRIVE, before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      table_name: 'application',
      operation: 'UPDATE',
      db_user: 'prb_app',
      actor_id: 'cand-0001',
      actor_role: 'candidate',
      ip: '203.0.113.7',
      device: 'Mozilla/5.0 (Linux; Android 14)',
      request_id: 'req-0001',
      reason: 'a reason',
      order_no: 'ORD/1',
      old_row: { post: null },
      new_row: { post: 'SI' },
    });
  });
});
