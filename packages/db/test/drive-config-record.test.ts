// R1-108 central migration 0038_drive_config_record (TC-R1-108-108, -126): the request to record a
// version, the guards of the states, the bind of each version of prb_recorder to a request, and the
// alert rows. packages/db has no API and no recorder: the rows are made by SQL.
//
// 1 world for the file: the super admins SA1 and SA2, the disabled super admin SA3, the PRB admin
// PA1, 2 ready drives and the open draft D1 of SA1. Most steps run in 1 transaction of the
// superuser that is rolled back: `as` changes session_user and the rights to those of a login. The
// tests with the name `real logins` connect with the logins and commit.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAdmin, withLogin } from './support/clients.js';
import {
  APP,
  CENTRAL,
  failure,
  inTx,
  insertStaff,
  sha256,
  type Run,
} from './support/publish-rows.js';
import {
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  RECORDER_PASSWORD,
  startWorld,
  type World,
} from './support/world.js';

const ADMIN = { user: 'prb_admin', password: ADMIN_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const RECORDER = { user: 'prb_recorder', password: RECORDER_PASSWORD };
type Login = 'prb_admin' | 'prb_recorder' | 'prb_app' | 'prb_otp_dir' | 'prb_migrator';

const REQUEST = 'drive_config_record_request';
const ALERT = 'drive_config_alert';
const DRIVE = 'kp_cons_2027';
const OLD_DRIVE = 'kp_old_2026';
const SA1 = randomUUID();
const SA2 = randomUUID();
const SA3 = randomUUID();
const PA1 = randomUUID();
const CONFIG = '{"driveCode":"kp_cons_2027","version":1}';
const CANDIDATES = '{"candidates":["রিনা"]}';
const OPEN_POINTS = '{"openPoints":[]}';
const HASH = sha256(CONFIG);
const DENIED = { code: '42501' };

// column, type, null allowed, default (in the order of the table)
const COLUMNS: Record<string, [string, string, boolean, string | null][]> = {
  [REQUEST]: [
    ['id', 'uuid', false, 'gen_random_uuid()'],
    ['draft_id', 'uuid', false, null],
    ['drive_code', 'text', false, null],
    ['version', 'integer', false, null],
    ['draft_revision', 'integer', false, null],
    ['content_hash', 'text', false, null],
    ['candidates_hash', 'text', false, null],
    ['open_points_hash', 'text', true, null],
    ['requested_by', 'uuid', false, null],
    ['requested_at', 'timestamp with time zone', false, 'clock_timestamp()'],
    ['reason', 'text', false, null],
    ['state', 'text', false, "'queued'::text"],
    ['attempts', 'integer', false, '0'],
    ['next_attempt_at', 'timestamp with time zone', false, 'now()'],
    ['claimed_at', 'timestamp with time zone', true, null],
    ['finished_at', 'timestamp with time zone', true, null],
    ['result_code', 'text', true, null],
    ['expected_version', 'integer', true, null],
  ],
  [ALERT]: [
    ['id', 'uuid', false, 'gen_random_uuid()'],
    ['kind', 'text', false, null],
    ['drive_code', 'text', false, null],
    ['version', 'integer', false, null],
    ['staff_id', 'uuid', false, null],
    ['created_at', 'timestamp with time zone', false, 'now()'],
    ['processed_at', 'timestamp with time zone', true, null],
  ],
};

const CONSTRAINTS: Record<string, string[]> = {
  [REQUEST]: [
    'drive_config_record_request_attempts_check',
    'drive_config_record_request_candidates_hash_check',
    'drive_config_record_request_claimed_check',
    'drive_config_record_request_content_hash_check',
    'drive_config_record_request_draft_id_fkey',
    'drive_config_record_request_draft_revision_check',
    'drive_config_record_request_drive_code_check',
    'drive_config_record_request_expected_version_check',
    'drive_config_record_request_finished_check',
    'drive_config_record_request_open_points_hash_check',
    'drive_config_record_request_pkey',
    'drive_config_record_request_reason_check',
    'drive_config_record_request_requested_by_fkey',
    'drive_config_record_request_result_check',
    'drive_config_record_request_result_code_check',
    'drive_config_record_request_state_check',
    'drive_config_record_request_version_check',
  ],
  [ALERT]: [
    'drive_config_alert_kind_check',
    'drive_config_alert_pkey',
    'drive_config_alert_staff_id_fkey',
  ],
};

const AUDIT = ['audit_delete_guard', 'audit_row', 'audit_truncate'];
const TRIGGERS: Record<string, string[]> = {
  [REQUEST]: [...AUDIT, 'drive_config_record_request_check', 'drive_config_record_request_guard'],
  [ALERT]: [...AUDIT, 'drive_config_alert_guard'],
  drive_config_draft: [...AUDIT, 'drive_config_draft_guard', 'drive_config_draft_writer_set'],
  drive_config_draft_test_set: [...AUDIT, 'drive_config_draft_test_set_guard'],
  drive_config_version: [
    ...AUDIT,
    'drive_config_alert_recorded',
    'drive_config_version_insert_only',
    'drive_config_version_request',
  ],
  drive_config_test_set: [
    ...AUDIT,
    'drive_config_test_set_insert_only',
    'drive_config_test_set_request',
  ],
  drive_config_publish: [...AUDIT, 'drive_config_alert_published', 'drive_config_publish_persons'],
};

let world: World;
let superuser: string;
let d1: string;

// Changes session_user, current_user and the rights to those of a login, until the end of the
// transaction. Only a connection of the superuser can do it.
async function as(c: pg.Client, login: string, actor = '', role = 'super_admin'): Promise<void> {
  await c.query(
    "select set_config('session_authorization', $1, true), set_config('prb.actor_id', $2, true), set_config('prb.actor_role', $3, true)",
    [login, actor, role],
  );
}

function rolledBack<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  return withAdmin(world, CENTRAL, (client) => inTx(client, fn));
}

async function insertDraft(c: pg.Client, driveCode: string, version = 1): Promise<string> {
  const draft = await c.query<{ id: string }>(
    "insert into drive_config_draft (drive_code, version, config, source_drive_code, source_version, source_content_hash, created_by, updated_by) values ($1, $2, $3, 'kp_cons_2024', 1, $4, $5, $5) returning id",
    [driveCode, version, CONFIG, sha256('source'), SA1],
  );
  const id = draft.rows[0]?.id ?? '';
  await c.query(
    'insert into drive_config_draft_test_set (draft_id, candidates, open_points) values ($1, $2, $3)',
    [id, CANDIDATES, OPEN_POINTS],
  );
  return id;
}

interface Request {
  draftId: string;
  driveCode: string;
  version: number;
  revision: number;
  contentHash: string;
  candidatesHash: string;
  openPointsHash: string | null;
  requestedBy: string;
  reason: string;
}

// Only the columns of the insert right of prb_admin.
async function insertRequest(c: pg.Client, change: Partial<Request> = {}): Promise<string> {
  const request: Request = {
    draftId: d1,
    driveCode: DRIVE,
    version: 1,
    revision: 1,
    contentHash: HASH,
    candidatesHash: sha256(CANDIDATES),
    openPointsHash: sha256(OPEN_POINTS),
    requestedBy: SA1,
    reason: 'Record version 1',
    ...change,
  };
  const result = await c.query<{ id: string }>(
    'insert into drive_config_record_request (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash, open_points_hash, requested_by, reason) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id',
    [
      request.draftId,
      request.driveCode,
      request.version,
      request.revision,
      request.contentHash,
      request.candidatesHash,
      request.openPointsHash,
      request.requestedBy,
      request.reason,
    ],
  );
  return result.rows[0]?.id ?? '';
}

function draftState(c: pg.Client, state: string, id = d1): Promise<pg.QueryResult> {
  return c.query('update drive_config_draft set state = $2 where id = $1', [id, state]);
}

function claim(c: pg.Client, id: string): Promise<pg.QueryResult> {
  return c.query(
    "update drive_config_record_request set state = 'running', attempts = attempts + 1, claimed_at = now() where id = $1",
    [id],
  );
}

type End = 'recorded' | 'refused' | 'failed';
function end(c: pg.Client, id: string, state: End): Promise<pg.QueryResult> {
  const code = { recorded: null, refused: 'invalid_config', failed: 'too_many_attempts' }[state];
  return c.query(
    'update drive_config_record_request set state = $2, finished_at = now(), result_code = $3 where id = $1',
    [id, state, code],
  );
}

function cancel(c: pg.Client, id: string): Promise<pg.QueryResult> {
  return c.query("update drive_config_record_request set state = 'cancelled' where id = $1", [id]);
}

// A request of SA1 for D1 in the state, made with the good steps of the 2 logins. The draft is
// `sent`. After it the session is the superuser again.
type RequestState = 'queued' | 'running' | 'cancelled' | End;
async function requestIn(
  c: pg.Client,
  state: RequestState,
  change: Partial<Request> = {},
): Promise<string> {
  await as(c, 'prb_admin', SA1);
  const id = await insertRequest(c, change);
  await draftState(c, 'sent', change.draftId ?? d1);
  if (state === 'cancelled') await cancel(c, id);
  if (state !== 'queued' && state !== 'cancelled') {
    await as(c, 'prb_recorder');
    await claim(c, id);
    if (state !== 'running') await end(c, id, state);
  }
  await as(c, superuser, SA1);
  return id;
}

function insertVersion(
  c: pg.Client,
  change: { driveCode?: string; version?: number; content?: string } = {},
): Promise<pg.QueryResult> {
  const { driveCode = DRIVE, version = 1, content = CONFIG } = change;
  return c.query(
    "insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2::int, $3, $4, $1 || '.v' || $2::int)",
    [driveCode, version, sha256(content), content],
  );
}

function insertTestSet(
  c: pg.Client,
  change: { driveCode?: string; candidates?: string; openPoints?: string | null } = {},
): Promise<pg.QueryResult> {
  const { driveCode = DRIVE, candidates = CANDIDATES, openPoints = OPEN_POINTS } = change;
  return c.query(
    'insert into drive_config_test_set (drive_code, version, candidates, open_points) values ($1, 1, $2, $3)',
    [driveCode, candidates, openPoints],
  );
}

async function alerts(
  c: pg.Client,
  driveCode = DRIVE,
): Promise<{ kind: string; staff_id: string }[]> {
  const result = await c.query<{ kind: string; staff_id: string }>(
    'select kind, staff_id from drive_config_alert where drive_code = $1 and version = 1 order by kind, staff_id',
    [driveCode],
  );
  return result.rows;
}

// 1 alert of the kind for each active super admin, `times` times.
function alertRows(kind: string, times = 1): { kind: string; staff_id: string }[] {
  return [SA1, SA2]
    .sort()
    .flatMap((staff_id) => Array.from({ length: times }, () => ({ kind, staff_id })));
}

// Each row of the tables of this migration and of the tables that it guards.
async function snapshot(): Promise<unknown> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<{ rows: unknown }>(
      "select jsonb_build_object('request', (select jsonb_agg(to_jsonb(t) order by t.id) from drive_config_record_request t), 'alert', (select jsonb_agg(to_jsonb(t) order by t.id) from drive_config_alert t), 'draft', (select jsonb_agg(to_jsonb(t) order by t.id) from drive_config_draft t), 'test_set', (select jsonb_agg(to_jsonb(t) order by t.draft_id) from drive_config_draft_test_set t), 'writer', (select jsonb_agg(to_jsonb(t) order by t.draft_id, t.staff_id) from drive_config_draft_writer t), 'version', (select jsonb_agg(to_jsonb(t) order by t.drive_code, t.version) from drive_config_version t), 'version_test_set', (select jsonb_agg(to_jsonb(t) order by t.drive_code, t.version) from drive_config_test_set t)) as rows",
    );
    return result.rows[0]?.rows;
  });
}

// A committed transaction of a real login with the audit context of SA1 (the recorder: no actor).
function commitAs<T>(
  login: { user: string; password: string },
  fn: (c: pg.Client) => Promise<T>,
): Promise<T> {
  return withLogin(world, login, CENTRAL, (client) =>
    inTx(
      client,
      async (c) => {
        await c.query("select set_config('prb.actor_id', $1, true)", [SA1]);
        return fn(c);
      },
      { commit: true },
    ),
  );
}

beforeAll(async () => {
  world = await startWorld();
  await world.stateC();
  await withAdmin(world, CENTRAL, async (client) => {
    const who = await client.query<{ u: string }>('select session_user::text as u');
    superuser = who.rows[0]?.u ?? '';
    await inTx(
      client,
      async (c) => {
        await insertStaff(c, SA1, 'sa1@prb.example.test', 'RINA DAS');
        await insertStaff(c, SA2, 'sa2@prb.example.test', 'TAPAS GHOSH');
        await insertStaff(c, SA3, 'sa3@prb.example.test', 'MITA PAL');
        await insertStaff(c, PA1, 'pa1@prb.example.test', 'ARUP SEN');
        await c.query("update staff_account set status = 'disabled' where id = $1", [SA3]);
        await c.query("update staff_account set role = 'prb_admin' where id = $1", [PA1]);
        for (const code of [DRIVE, OLD_DRIVE]) {
          await c.query(
            "insert into drive_database (drive_code, host, port, database_name, state, schema_version) values ($1, 'localhost', 5432, 'prb_drive_' || $1, 'ready', '0001_platform')",
            [code],
          );
        }
      },
      { commit: true },
    );
  });
  d1 = await commitAs(ADMIN, (c) => insertDraft(c, DRIVE));
});

afterAll(async () => {
  await world.stop();
});

describe('R1-108 the record request, the guards and the alerts', () => {
  it('TC-R1-108-108 (shape) columns, constraints, indexes, triggers and functions', async () => {
    await withAdmin(world, CENTRAL, async (client) => {
      for (const table of [REQUEST, ALERT]) {
        const columns = await client.query<{
          name: string;
          type: string;
          nullable: boolean;
          def: string | null;
        }>(
          "select column_name as name, data_type as type, is_nullable = 'YES' as nullable, column_default as def from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
          [table],
        );
        expect(
          columns.rows.map((r) => [r.name, r.type, r.nullable, r.def]),
          table,
        ).toEqual(COLUMNS[table]);
        // Not the NOT NULL constraints, which PostgreSQL 18 also lists.
        const constraints = await client.query<{ name: string }>(
          "select conname::text as name from pg_constraint where conrelid = $1::regclass and contype <> 'n'",
          [`public.${table}`],
        );
        expect(constraints.rows.map((r) => r.name).sort(), table).toEqual(CONSTRAINTS[table]);
        const owner = await client.query(
          'select pg_get_userbyid(relowner)::text as owner from pg_class where oid = $1::regclass',
          [`public.${table}`],
        );
        expect(owner.rows, table).toEqual([{ owner: 'prb_owner' }]);
      }

      for (const [table, names] of Object.entries(TRIGGERS)) {
        const triggers = await client.query<{ name: string; enabled: string }>(
          'select t.tgname::text as name, t.tgenabled::text as enabled from pg_trigger t where t.tgrelid = $1::regclass and not t.tgisinternal order by t.tgname collate "C"',
          [`public.${table}`],
        );
        expect(triggers.rows, table).toEqual(names.map((name) => ({ name, enabled: 'O' })));
      }
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);

      const indexes = await client.query<{ def: string }>(
        "select indexdef as def from pg_indexes where tablename in ('drive_config_record_request', 'drive_config_alert') and indexname not like '%\\_pkey' order by indexname",
      );
      expect(indexes.rows.map((r) => r.def)).toEqual([
        'CREATE INDEX drive_config_alert_pending_idx ON public.drive_config_alert USING btree (created_at, id) WHERE (processed_at IS NULL)',
        "CREATE INDEX drive_config_record_request_claim_idx ON public.drive_config_record_request USING btree (next_attempt_at, id) WHERE (state = ANY (ARRAY['queued'::text, 'running'::text]))",
        "CREATE UNIQUE INDEX drive_config_record_request_one_live_key ON public.drive_config_record_request USING btree (draft_id) WHERE (state = ANY (ARRAY['queued'::text, 'running'::text]))",
        'CREATE INDEX drive_config_record_request_version_idx ON public.drive_config_record_request USING btree (drive_code, version, content_hash)',
      ]);

      const functions = await client.query(
        "select p.proname::text as name, pg_get_userbyid(p.proowner)::text as owner, p.prosecdef as definer, p.proconfig as config, array(select r.role from (values ('public'), ('prb_app'), ('prb_admin'), ('prb_otp_dir'), ('prb_recorder'), ('prb_read')) as r(role) where has_function_privilege(r.role, p.oid, 'EXECUTE')) as execute from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any ($1) order by p.proname collate \"C\"",
        [
          [
            'drive_config_alert_guard',
            'drive_config_alert_published',
            'drive_config_alert_recorded',
            'drive_config_draft_guard',
            'drive_config_draft_test_set_guard',
            'drive_config_publish_persons',
            'drive_config_record_request_check',
            'drive_config_record_request_guard',
            'drive_config_test_set_request',
            'drive_config_version_request',
          ],
        ],
      );
      const fn = (name: string, definer = true): unknown => ({
        name,
        owner: 'prb_owner',
        definer,
        config: ['search_path=pg_catalog, pg_temp'],
        execute: [],
      });
      expect(functions.rows).toEqual([
        fn('drive_config_alert_guard', false),
        fn('drive_config_alert_published'),
        fn('drive_config_alert_recorded'),
        fn('drive_config_draft_guard'),
        fn('drive_config_draft_test_set_guard'),
        fn('drive_config_publish_persons', false),
        fn('drive_config_record_request_check'),
        fn('drive_config_record_request_guard'),
        fn('drive_config_test_set_request'),
        fn('drive_config_version_request'),
      ]);
    });
  });

  it('TC-R1-108-108 a refused step gives 42501 for the 2 logins, and changes no row', async () => {
    const before = await snapshot();
    const requestState = (state: string): Run => {
      return (c) => c.query('update drive_config_record_request set state = $1', [state]);
    };
    const runningTo = (state: string, attempts: string): Run => {
      return (c) =>
        c.query(
          'update drive_config_record_request set state = $1, attempts = attempts + $2::int, claimed_at = now(), finished_at = case when $1 = any ($3) then now() end',
          [state, attempts, ['recorded', 'refused', 'failed']],
        );
    };
    const draft = (state: string): Run => {
      return (c) => draftState(c, state);
    };
    const GUARD = 'drive_config_draft_state';
    const NOT_OPEN = 'drive_config_draft_not_open';
    const VERSION = 'drive_config_draft_version';
    const STATE = 'drive_config_record_request_state';
    const NO_RIGHT = `permission denied for table ${REQUEST}`;
    const NO_DRAFT_RIGHT = 'permission denied for table drive_config_draft';
    const open: Run = () => Promise.resolve();
    const inState = (state: RequestState): Run => {
      return (c) => requestIn(c, state);
    };
    const recorded: Run = async (c) => {
      await requestIn(c, 'recorded');
      await as(c, 'prb_recorder');
      await draftState(c, 'recorded');
    };
    const insertWith = (column: 'state' | 'result_code' | 'attempts' | 'requested_at'): Run => {
      return (c) => {
        const values = [d1, HASH, SA1];
        switch (column) {
          case 'state':
            return c.query(
              "insert into drive_config_record_request (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash, requested_by, reason, state) values ($1, 'kp_cons_2027', 1, 1, $2, $2, $3, 'r', 'queued')",
              values,
            );
          case 'result_code':
            return c.query(
              "insert into drive_config_record_request (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash, requested_by, reason, result_code) values ($1, 'kp_cons_2027', 1, 1, $2, $2, $3, 'r', null)",
              values,
            );
          case 'attempts':
            return c.query(
              "insert into drive_config_record_request (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash, requested_by, reason, attempts) values ($1, 'kp_cons_2027', 1, 1, $2, $2, $3, 'r', 0)",
              values,
            );
          case 'requested_at':
            return c.query(
              "insert into drive_config_record_request (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash, requested_by, reason, requested_at) values ($1, 'kp_cons_2027', 1, 1, $2, $2, $3, 'r', now())",
              values,
            );
        }
      };
    };

    // login, label, the state before, the statement, the message
    const refused: [Login, string, Run, Run, string][] = [
      ['prb_admin', 'open -> sent, no request', open, draft('sent'), GUARD],
      ['prb_admin', 'open -> recorded', open, draft('recorded'), GUARD],
      ['prb_admin', 'sent -> open, queued', inState('queued'), draft('open'), GUARD],
      ['prb_admin', 'sent -> open, running', inState('running'), draft('open'), GUARD],
      ['prb_admin', 'sent -> open, refused', inState('refused'), draft('open'), GUARD],
      ['prb_admin', 'sent -> discarded', inState('queued'), draft('discarded'), GUARD],
      ['prb_admin', 'sent -> recorded', inState('recorded'), draft('recorded'), GUARD],
      ['prb_admin', 'recorded -> open', recorded, draft('open'), GUARD],
      ['prb_admin', 'recorded -> discarded', recorded, draft('discarded'), GUARD],
      [
        'prb_admin',
        'sent, a new text',
        inState('queued'),
        (c) => c.query("update drive_config_draft set config = '{}'"),
        NOT_OPEN,
      ],
      [
        'prb_admin',
        'sent, a new revision',
        inState('queued'),
        (c) => c.query('update drive_config_draft set revision = revision + 1'),
        NOT_OPEN,
      ],
      [
        'prb_admin',
        'sent, another last writer',
        inState('queued'),
        (c) => c.query('update drive_config_draft set updated_by = $1', [SA2]),
        NOT_OPEN,
      ],
      [
        'prb_admin',
        'sent, new test candidates',
        inState('queued'),
        (c) => c.query("update drive_config_draft_test_set set candidates = '{}'"),
        NOT_OPEN,
      ],
      [
        'prb_admin',
        'a new version, the same revision',
        open,
        (c) => c.query("update drive_config_draft set version = 2, config = '{}'"),
        VERSION,
      ],
      [
        'prb_admin',
        'a new version, the same text',
        open,
        (c) => c.query('update drive_config_draft set version = 2, revision = revision + 1'),
        VERSION,
      ],
      ['prb_admin', 'queued -> recorded', inState('queued'), requestState('recorded'), STATE],
      ['prb_admin', 'queued -> running', inState('queued'), requestState('running'), STATE],
      ['prb_admin', 'cancelled -> queued', inState('cancelled'), requestState('queued'), STATE],
      ['prb_admin', 'running -> cancelled', inState('running'), requestState('cancelled'), STATE],
      ['prb_admin', 'recorded -> cancelled', recorded, requestState('cancelled'), STATE],
      [
        'prb_admin',
        'a hash',
        inState('queued'),
        (c) => c.query('update drive_config_record_request set content_hash = content_hash'),
        NO_RIGHT,
      ],
      [
        'prb_admin',
        'the requester',
        inState('queued'),
        (c) => c.query('update drive_config_record_request set requested_by = $1', [SA2]),
        NO_RIGHT,
      ],
      [
        'prb_admin',
        'finished_at',
        inState('queued'),
        (c) => c.query('update drive_config_record_request set finished_at = now()'),
        NO_RIGHT,
      ],
      ['prb_admin', 'insert a state', open, insertWith('state'), NO_RIGHT],
      ['prb_admin', 'insert a result', open, insertWith('result_code'), NO_RIGHT],
      ['prb_admin', 'insert attempts', open, insertWith('attempts'), NO_RIGHT],
      ['prb_admin', 'insert a time', open, insertWith('requested_at'), NO_RIGHT],
      [
        'prb_admin',
        'delete',
        inState('queued'),
        (c) => c.query('delete from drive_config_record_request'),
        NO_RIGHT,
      ],
      ['prb_recorder', 'open -> recorded', open, draft('recorded'), GUARD],
      ['prb_recorder', 'open -> discarded', open, draft('discarded'), GUARD],
      ['prb_recorder', 'sent -> discarded', inState('refused'), draft('discarded'), GUARD],
      ['prb_recorder', 'sent -> sent', inState('running'), draft('sent'), GUARD],
      ['prb_recorder', 'sent -> open, running', inState('running'), draft('open'), GUARD],
      ['prb_recorder', 'sent -> open, recorded', inState('recorded'), draft('open'), GUARD],
      ['prb_recorder', 'sent -> open, cancelled', inState('cancelled'), draft('open'), GUARD],
      ['prb_recorder', 'sent -> recorded, running', inState('running'), draft('recorded'), GUARD],
      ['prb_recorder', 'sent -> recorded, failed', inState('failed'), draft('recorded'), GUARD],
      ['prb_recorder', 'recorded -> open', recorded, draft('open'), GUARD],
      [
        'prb_recorder',
        'the draft text',
        inState('running'),
        (c) => c.query("update drive_config_draft set config = '{}'"),
        NO_DRAFT_RIGHT,
      ],
      [
        'prb_recorder',
        'the reason of a request',
        inState('running'),
        (c) => c.query("update drive_config_record_request set reason = 'x'"),
        NO_RIGHT,
      ],
      [
        'prb_recorder',
        'the hash of a request',
        inState('running'),
        (c) => c.query('update drive_config_record_request set content_hash = content_hash'),
        NO_RIGHT,
      ],
      ['prb_recorder', 'insert a request', open, (c) => insertRequest(c), NO_RIGHT],
      ['prb_recorder', 'a claim, no new try', inState('queued'), runningTo('running', '0'), STATE],
      ['prb_recorder', 'a claim, 2 tries', inState('queued'), runningTo('running', '2'), STATE],
      ['prb_recorder', 'queued -> recorded', inState('queued'), runningTo('recorded', '0'), STATE],
      ['prb_recorder', 'an end, 1 more try', inState('running'), runningTo('recorded', '1'), STATE],
      [
        'prb_recorder',
        'an end, 1 try fewer',
        inState('running'),
        runningTo('recorded', '-1'),
        STATE,
      ],
      [
        'prb_recorder',
        'running -> cancelled',
        inState('running'),
        runningTo('cancelled', '0'),
        STATE,
      ],
      ['prb_recorder', 'recorded -> queued', inState('recorded'), runningTo('queued', '0'), STATE],
      ['prb_recorder', 'failed -> running', inState('failed'), runningTo('running', '1'), STATE],
      [
        'prb_recorder',
        'cancelled -> running',
        inState('cancelled'),
        runningTo('running', '1'),
        STATE,
      ],
    ];
    for (const [login, label, prepare, statement, message] of refused) {
      await rolledBack(async (c) => {
        await prepare(c);
        await as(c, login, login === 'prb_admin' ? SA1 : '');
        expect(await failure(statement(c)), `${login}: ${label}`).toMatchObject({
          code: '42501',
          message,
        });
      });
    }

    // No other login has a right on the request table.
    for (const login of ['prb_app', 'prb_otp_dir', 'prb_read']) {
      await rolledBack(async (c) => {
        await as(c, login);
        expect(await failure(c.query('select id from drive_config_record_request')), login).toEqual(
          { code: '42501', message: NO_RIGHT, constraint: undefined },
        );
      });
    }
    expect(await snapshot()).toEqual(before);
  });

  it('TC-R1-108-108 (good steps) each correct change of a state passes', async () => {
    const before = await snapshot();
    // A cancel: the database writes the time of the end. Then a new send of the same draft, a
    // fault, a second try, a refusal, and the draft is open again.
    await rolledBack(async (c) => {
      const first = await requestIn(c, 'cancelled');
      await as(c, 'prb_admin', SA1);
      const row = await c.query(
        'select finished_at is not null as finished, result_code from drive_config_record_request where id = $1',
        [first],
      );
      expect(row.rows).toEqual([{ finished: true, result_code: null }]);
      expect((await draftState(c, 'open')).rowCount).toBe(1);

      const second = await requestIn(c, 'running');
      await as(c, 'prb_recorder');
      const again = await c.query(
        "update drive_config_record_request set state = 'queued', next_attempt_at = now() + interval '1 minute' where id = $1 and state = 'running' and attempts = 1",
        [second],
      );
      expect(again.rowCount).toBe(1);
      await claim(c, second);
      // A stale claim: running -> running counts 1 more try.
      await claim(c, second);
      await end(c, second, 'refused');
      expect((await draftState(c, 'open')).rowCount).toBe(1);
      const result = await c.query(
        'select state, attempts, result_code from drive_config_record_request where id = $1',
        [second],
      );
      expect(result.rows).toEqual([
        { state: 'refused', attempts: 3, result_code: 'invalid_config' },
      ]);
      // The recorder writes no writer row.
      const writers = await c.query('select staff_id from drive_config_draft_writer');
      expect(writers.rows).toEqual([{ staff_id: SA1 }]);
    });

    // `failed` opens the draft too.
    await rolledBack(async (c) => {
      await requestIn(c, 'failed');
      await as(c, 'prb_recorder');
      expect((await draftState(c, 'open')).rowCount).toBe(1);
    });

    // The next version, the accept of changed results (SA2 is then a writer) and the discard.
    await rolledBack(async (c) => {
      await as(c, 'prb_admin', SA1);
      const moved = await c.query(
        "update drive_config_draft set version = 2, config = '{}', revision = revision + 1, updated_by = $1, updated_at = now()",
        [SA1],
      );
      expect(moved.rowCount).toBe(1);
      await as(c, 'prb_admin', SA2);
      const accepted = await c.query(
        "update drive_config_draft_test_set set candidates = '{}' where draft_id = $1",
        [d1],
      );
      expect(accepted.rowCount).toBe(1);
      const writers = await c.query<{ staff_id: string }>(
        'select staff_id from drive_config_draft_writer',
      );
      expect(writers.rows.map((r) => r.staff_id).sort()).toEqual([SA1, SA2].sort());
      expect((await draftState(c, 'discarded')).rowCount).toBe(1);
    });

    // An update of the test set needs the person, for each login.
    for (const login of ['prb_admin', 'prb_migrator']) {
      await rolledBack(async (c) => {
        await as(c, login, '');
        const refused = failure(
          c.query("update drive_config_draft_test_set set candidates = '{}'"),
        );
        expect(await refused, login).toMatchObject({
          code: '42501',
          message: 'drive_config_draft_actor_mismatch',
        });
      });
    }

    // 1 live request for each draft, and no second draft of the code beside a sent one.
    await rolledBack(async (c) => {
      await as(c, 'prb_admin', SA1);
      await insertRequest(c);
      expect(await failure(insertRequest(c))).toMatchObject({
        code: '23505',
        constraint: 'drive_config_record_request_one_live_key',
      });
    });
    await rolledBack(async (c) => {
      await requestIn(c, 'queued');
      await as(c, 'prb_admin', SA1);
      expect(await failure(insertDraft(c, DRIVE))).toMatchObject({
        code: '23505',
        constraint: 'drive_config_draft_one_open_key',
      });
    });
    expect(await snapshot()).toEqual(before);
  });

  it('TC-R1-108-108 (checks) the reason, the result and the expected version', async () => {
    const insertReason = (reason: string): Promise<unknown> =>
      rolledBack(async (c) => {
        await as(c, 'prb_admin', SA1);
        return failure(insertRequest(c, { reason }));
      });
    for (const reason of ['', 'line 1\nline 2', 'a\u0085b', 'a\u007fb', 'x'.repeat(1001)]) {
      expect(await insertReason(reason), JSON.stringify(reason.slice(0, 20))).toMatchObject({
        code: '23514',
        constraint: 'drive_config_record_request_reason_check',
      });
    }
    for (const reason of ['x'.repeat(1000), 'সংস্করণ ১\u2028শেষ']) {
      await rolledBack(async (c) => {
        await as(c, 'prb_admin', SA1);
        expect(await insertRequest(c, { reason })).not.toBe('');
      });
    }

    const RESULT = 'drive_config_record_request_result_check';
    const EXPECTED = 'drive_config_record_request_expected_version_check';
    const cases: [string, string | null, number | null, boolean, string][] = [
      ['recorded', 'invalid_config', null, true, RESULT],
      ['refused', null, null, true, RESULT],
      ['refused', 'version_gap', null, true, EXPECTED],
      ['refused', 'invalid_config', 2, true, EXPECTED],
      ['refused', 'other_code', null, true, 'drive_config_record_request_result_code_check'],
      ['refused', 'invalid_config', null, false, 'drive_config_record_request_finished_check'],
    ];
    for (const [state, code, expected, finished, constraint] of cases) {
      await rolledBack(async (c) => {
        await requestIn(c, 'running');
        await as(c, 'prb_recorder');
        const refused = await failure(
          c.query(
            'update drive_config_record_request set state = $1, result_code = $2, expected_version = $3, finished_at = case when $4 then now() end',
            [state, code, expected, finished],
          ),
        );
        expect(refused, `${state} ${String(code)}`).toMatchObject({ code: '23514', constraint });
      });
    }
    await rolledBack(async (c) => {
      await requestIn(c, 'running');
      await as(c, 'prb_recorder');
      const gap = await c.query(
        "update drive_config_record_request set state = 'refused', result_code = 'version_gap', expected_version = 2, finished_at = now()",
      );
      expect(gap.rowCount).toBe(1);
    });
  });

  it('TC-R1-108-97 (rights) prb_recorder has exactly the rights of the migration', async () => {
    await withAdmin(world, CENTRAL, async (client) => {
      const tables = await client.query<{ right: string }>(
        "select p || ' ' || c.relname as right from pg_class c cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as p where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f') and has_table_privilege('prb_recorder', c.oid, p) order by 1",
      );
      expect(tables.rows.map((r) => r.right).sort()).toEqual([
        'INSERT audit_event',
        'SELECT district',
        'SELECT drive_config_draft',
        'SELECT drive_config_draft_test_set',
        'SELECT drive_config_draft_writer',
        'SELECT drive_config_record_request',
        'SELECT drive_config_test_set',
        'SELECT drive_config_version',
        'SELECT drive_database',
        'SELECT subdivision',
      ]);
      // The column rights that do not come from a table right.
      const columns = await client.query<{ name: string; columns: string }>(
        "select p || ' ' || c.relname as name, string_agg(a.attname, ' ' order by a.attname collate \"C\") as columns from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) as p where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f') and has_column_privilege('prb_recorder', c.oid, a.attnum, p) and not has_table_privilege('prb_recorder', c.oid, p) group by 1",
      );
      expect(Object.fromEntries(columns.rows.map((r) => [r.name, r.columns]))).toEqual({
        'SELECT staff_account': 'id role status',
        'INSERT drive_config_version': 'content content_hash drive_code rules_version version',
        'INSERT drive_config_test_set': 'candidates drive_code open_points version',
        'UPDATE drive_config_draft': 'state',
        'UPDATE drive_config_record_request':
          'attempts claimed_at expected_version finished_at next_attempt_at result_code state',
      });
      const others = await client.query(
        "select 'function ' || p.oid::regprocedure::text as name from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('prb_recorder', p.oid, 'EXECUTE') union all select 'sequence ' || c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and case when c.relkind = 'S' then has_sequence_privilege('prb_recorder', c.oid, 'USAGE, SELECT, UPDATE') end union all select 'schema create' where has_schema_privilege('prb_recorder', 'public', 'CREATE') union all select 'database ' || p from unnest(array['CREATE', 'TEMPORARY']) as p where has_database_privilege('prb_recorder', 'prb_central', p)",
      );
      expect(others.rows).toEqual([]);
    });

    await withLogin(world, RECORDER, CENTRAL, async (recorder) => {
      const statements: [string, Run][] = [
        ['audit_event', (c) => c.query('select id from audit_event')],
        ['audit_change', (c) => c.query('select id from audit_change')],
        ['staff_account', (c) => c.query('select email from staff_account')],
        [ALERT, (c) => c.query('select id from drive_config_alert')],
        ['drive_config_publish', (c) => c.query('select version from drive_config_publish')],
        ['drive_config_version', (c) => c.query('delete from drive_config_version')],
        ['drive_config_version', (c) => c.query('truncate drive_config_version')],
      ];
      for (const [table, statement] of statements) {
        expect(await failure(statement(recorder)), table).toMatchObject({
          code: '42501',
          message: `permission denied for table ${table}`,
        });
      }
      const staff = await recorder.query('select id, role, status from staff_account');
      expect(staff.rows).toHaveLength(4);
    });
  });

  it('TC-R1-108-95 (trigger) the person of a request is the super admin of the audit context', async () => {
    const refusals: [string, string, string][] = [
      ['another person', SA2, 'super_admin'],
      ['the role prb_admin', SA1, 'prb_admin'],
      ['the role system', SA1, 'system'],
      ['no actor', '', 'super_admin'],
      ['no context', '', ''],
    ];
    // The rule is for each login.
    for (const login of ['prb_admin', 'prb_migrator']) {
      for (const [label, actor, role] of refusals) {
        await rolledBack(async (c) => {
          await as(c, login, actor, role);
          expect(await failure(insertRequest(c)), `${login}: ${label}`).toMatchObject({
            code: '42501',
            message: 'drive_config_record_request_actor_mismatch',
          });
        });
      }
    }
    // The settings were never set in this session.
    await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
      expect(await failure(insertRequest(client))).toMatchObject({
        code: '42501',
        message: 'drive_config_record_request_actor_mismatch',
      });
    });
    // The ID of the context in capital letters is the same person.
    await rolledBack(async (c) => {
      await as(c, 'prb_admin', SA1.toUpperCase());
      expect(await insertRequest(c)).not.toBe('');
    });

    // The request is for the present state of an open draft.
    const mismatches: [string, Partial<Request>][] = [
      ['another drive', { driveCode: OLD_DRIVE }],
      ['another version', { version: 2 }],
      ['another revision', { revision: 2 }],
      ['an unknown draft', { draftId: randomUUID() }],
    ];
    for (const [label, change] of mismatches) {
      await rolledBack(async (c) => {
        await as(c, 'prb_admin', SA1);
        expect(await failure(insertRequest(c, change)), label).toMatchObject({
          code: '42501',
          message: 'drive_config_record_request_draft_mismatch',
        });
      });
    }
    await rolledBack(async (c) => {
      await as(c, 'prb_admin', SA1);
      await draftState(c, 'discarded');
      expect(await failure(insertRequest(c))).toMatchObject({
        code: '42501',
        message: 'drive_config_record_request_draft_mismatch',
      });
    });
  });

  it('TC-R1-108-126 (steps) a version and a test set of prb_recorder need the running request', async () => {
    const before = await snapshot();
    const NO_VERSION = { code: '42501', message: 'drive_config_version_no_request' };
    const NO_TEST_SET = { code: '42501', message: 'drive_config_test_set_no_request' };

    await rolledBack(async (c) => {
      await as(c, 'prb_recorder');
      expect(await failure(insertVersion(c)), 'no request').toMatchObject(NO_VERSION);
    });
    for (const state of ['queued', 'recorded', 'failed', 'refused', 'cancelled'] as const) {
      await rolledBack(async (c) => {
        await requestIn(c, state);
        await as(c, 'prb_recorder');
        expect(await failure(insertVersion(c)), state).toMatchObject(NO_VERSION);
      });
    }
    const others: [string, Parameters<typeof insertVersion>[1]][] = [
      ['another text', { content: '{}' }],
      ['another version', { version: 2 }],
      ['another drive', { driveCode: OLD_DRIVE }],
    ];
    for (const [label, change] of others) {
      await rolledBack(async (c) => {
        await requestIn(c, 'running');
        await as(c, 'prb_recorder');
        expect(await failure(insertVersion(c, change)), label).toMatchObject(NO_VERSION);
      });
    }

    const testSets: [string, Parameters<typeof insertTestSet>[1]][] = [
      ['other candidates', { candidates: '{"candidates":[]}' }],
      ['other open points', { openPoints: '{}' }],
      ['no open points', { openPoints: null }],
    ];
    for (const [label, change] of testSets) {
      await rolledBack(async (c) => {
        await requestIn(c, 'running');
        await as(c, 'prb_recorder');
        await insertVersion(c);
        expect(await failure(insertTestSet(c, change)), label).toMatchObject(NO_TEST_SET);
      });
    }
    // The request has no open points: the test set has none too.
    await rolledBack(async (c) => {
      await requestIn(c, 'running', { openPointsHash: null });
      await as(c, 'prb_recorder');
      await insertVersion(c);
      expect((await insertTestSet(c, { openPoints: null })).rowCount).toBe(1);
    });
    await rolledBack(async (c) => {
      await requestIn(c, 'running', { openPointsHash: null });
      await as(c, 'prb_recorder');
      await insertVersion(c);
      expect(await failure(insertTestSet(c))).toMatchObject(NO_TEST_SET);
    });
    // The request ended between the 2 inserts.
    await rolledBack(async (c) => {
      const id = await requestIn(c, 'running');
      await as(c, 'prb_recorder');
      await insertVersion(c);
      await end(c, id, 'recorded');
      expect(await failure(insertTestSet(c))).toMatchObject(NO_TEST_SET);
    });
    expect(await snapshot()).toEqual(before);
  });

  it('TC-R1-108-126 (real logins) an old version gets no test set; the good pair passes', async () => {
    // The command login inserts a version with no request, as before. The version has no test set.
    await commitAs(MIGRATOR, (c) => insertVersion(c, { driveCode: OLD_DRIVE }));
    const request = await commitAs(ADMIN, async (c) => {
      const draftId = await insertDraft(c, OLD_DRIVE);
      const id = await insertRequest(c, { draftId, driveCode: OLD_DRIVE });
      await draftState(c, 'sent', draftId);
      return id;
    });
    await commitAs(RECORDER, (c) => claim(c, request));
    await withLogin(world, RECORDER, CENTRAL, async (recorder) => {
      expect(await failure(insertTestSet(recorder, { driveCode: OLD_DRIVE }))).toMatchObject({
        code: '42501',
        message: 'drive_config_test_set_no_request',
      });
    });
    await commitAs(MIGRATOR, (c) => insertTestSet(c, { driveCode: OLD_DRIVE }));

    // The good steps: the send, the claim, then the version, the test set and the 2 ends in 1
    // transaction.
    const good = await commitAs(ADMIN, async (c) => {
      const id = await insertRequest(c);
      expect((await draftState(c, 'sent')).rowCount).toBe(1);
      return id;
    });
    await commitAs(RECORDER, (c) => claim(c, good));
    await commitAs(RECORDER, async (c) => {
      const lock = await c.query(
        "select id from drive_config_record_request where id = $1 and state = 'running' and attempts = 1 for update",
        [good],
      );
      expect(lock.rowCount).toBe(1);
      await insertVersion(c);
      await insertTestSet(c);
      await end(c, good, 'recorded');
      expect((await draftState(c, 'recorded')).rowCount).toBe(1);
    });

    await withAdmin(world, CENTRAL, async (client) => {
      const versions = await client.query(
        'select v.drive_code, v.recorded_by, t.candidates from drive_config_version v join drive_config_test_set t using (drive_code, version) order by 1',
      );
      expect(versions.rows).toEqual([
        { drive_code: DRIVE, recorded_by: 'prb_recorder', candidates: CANDIDATES },
        { drive_code: OLD_DRIVE, recorded_by: 'prb_migrator', candidates: CANDIDATES },
      ]);
      // The command gives the alert too.
      expect(await alerts(client)).toEqual(alertRows('recorded'));
      expect(await alerts(client, OLD_DRIVE)).toEqual(alertRows('recorded'));
      // The audit rows of the recorder: its login and no actor.
      const changes = await client.query(
        "select table_name, operation, actor_id, count(*)::int as n from audit_change where db_user = 'prb_recorder' and coalesce(new_row ->> 'drive_code', $1) = $1 group by 1, 2, 3 order by 1, 2",
        [DRIVE],
      );
      expect(changes.rows).toEqual([
        { table_name: ALERT, operation: 'INSERT', actor_id: null, n: 2 },
        { table_name: 'drive_config_draft', operation: 'UPDATE', actor_id: null, n: 1 },
        { table_name: REQUEST, operation: 'UPDATE', actor_id: null, n: 2 },
        { table_name: 'drive_config_test_set', operation: 'INSERT', actor_id: null, n: 1 },
        { table_name: 'drive_config_version', operation: 'INSERT', actor_id: null, n: 1 },
      ]);
    });
  });

  it('TC-R1-108-119 (trigger) and TC-R1-108-120 (trigger) 1 alert for each active super admin at each record and each publish', async () => {
    // The version of the test before is there. SA3 is disabled and PA1 is a PRB admin: no row.
    await rolledBack(async (c) => {
      const published = async (): Promise<{ kind: string; staff_id: string }[]> => {
        await as(c, superuser, SA1);
        const rows = (await alerts(c)).filter((row) => row.kind === 'published');
        await as(c, 'prb_admin', SA2);
        return rows;
      };
      const publishState = (state: string): Promise<unknown> =>
        c.query('update drive_config_publish set state = $2 where drive_code = $1', [DRIVE, state]);
      await as(c, 'prb_admin', SA1);
      await c.query(
        "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at) values ($1, 1, 'prepared', $2, $3, now())",
        [DRIVE, HASH, SA1],
      );
      expect(await published()).toEqual([]);
      await c.query(
        "update drive_config_publish set state = 'approved', decided_by = $1, decided_at = now()",
        [SA2],
      );
      await publishState('awaiting_recheck');
      expect(await published()).toEqual([]);
      await publishState('published');
      expect(await published()).toEqual(alertRows('published'));
      // The state stays: no new row.
      await c.query('update drive_config_publish set live_at = now(), state = state');
      expect(await published()).toEqual(alertRows('published'));
      // An old version becomes live again.
      await publishState('superseded');
      await publishState('published');
      expect(await published()).toEqual(alertRows('published', 2));

      await as(c, superuser, SA1);
      const changes = await c.query(
        "select db_user, actor_id, count(*)::int as n from audit_change where table_name = 'drive_config_alert' and new_row ->> 'kind' = 'published' group by 1, 2",
      );
      expect(changes.rows).toEqual([{ db_user: 'prb_admin', actor_id: SA2, n: 4 }]);
    });

    // An insert in the state published gives the rows too. prb_app has the same trigger.
    await rolledBack(async (c) => {
      await as(c, 'prb_app', SA1);
      await c.query(
        "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at) values ($1, 1, 'published', $2, $3, now())",
        [DRIVE, HASH, SA1],
      );
      expect(await alerts(c)).toEqual([...alertRows('published'), ...alertRows('recorded')]);
    });
  });

  it('TC-R1-108-108 (alert) an alert row is processed 1 time, and its other columns never change', async () => {
    const PROCESSED = { code: '42501', message: 'drive_config_alert_processed' };
    for (const login of ['prb_app', 'prb_admin'] as const) {
      const mark = (c: pg.Client): Promise<pg.QueryResult> =>
        c.query('update drive_config_alert set processed_at = now()');
      await rolledBack(async (c) => {
        await as(c, login, SA1);
        expect((await mark(c)).rowCount, login).toBeGreaterThan(0);
        expect(await failure(mark(c)), login).toMatchObject(PROCESSED);
      });
      await rolledBack(async (c) => {
        await as(c, login, SA1);
        await mark(c);
        const clear = c.query('update drive_config_alert set processed_at = null');
        expect(await failure(clear), login).toMatchObject(PROCESSED);
      });
      const statements: [string, Run][] = [
        ['staff_id', (c) => c.query('update drive_config_alert set staff_id = staff_id')],
        [
          'insert',
          (c) =>
            c.query(
              "insert into drive_config_alert (kind, drive_code, version, staff_id) values ('recorded', $1, 1, $2)",
              [DRIVE, SA1],
            ),
        ],
        ['delete', (c) => c.query('delete from drive_config_alert')],
      ];
      for (const [label, statement] of statements) {
        await rolledBack(async (c) => {
          await as(c, login, SA1);
          expect(await failure(statement(c)), `${login} ${label}`).toMatchObject({
            ...DENIED,
            message: `permission denied for table ${ALERT}`,
          });
        });
      }
    }
    // The real login of the worker.
    await withLogin(world, APP, CENTRAL, async (client) => {
      expect((await client.query('select id from drive_config_alert')).rowCount).toBe(4);
    });
    // No other login has a right.
    for (const login of ['prb_recorder', 'prb_otp_dir', 'prb_read']) {
      await rolledBack(async (c) => {
        await as(c, login);
        expect(await failure(c.query('select id from drive_config_alert')), login).toMatchObject(
          DENIED,
        );
      });
    }
  });
});
