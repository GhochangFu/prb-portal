// R1-03: the trigger check of the migration runner (a fixed query in TypeScript) and the database
// function audit_trigger_problems() give the same rows for each broken state (TC-R1-03-31). Each
// state is applied in a transaction that is rolled back.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_LOGIN_DRIVE_MIGRATION,
  auditRecordChangeSource,
  auditTriggerProblems,
  REDACTION_LISTS,
} from '../src/audit-triggers.js';
import { executeMigrationSql } from '../src/migration-sql.js';
import {
  DRIVE_BROKEN,
  REPLACES_CHECK,
  WRONG_KEY,
  type BrokenState,
  type Problem,
} from './support/broken-triggers.js';
import { driveDb } from './support/clients.js';
import { startWorld, type World } from './support/world.js';

let world: World;
let db: Kysely<unknown>;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
  const url = new URL(world.adminUrl);
  url.pathname = `/${driveDb('drive_a')}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
  pool.on('error', () => undefined);
  db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
});

afterAll(async () => {
  await db.destroy();
  await world.stop();
});

const DISABLE_ALL: BrokenState = {
  file: '9231_test_disable_all',
  // R1-16 (review fix 6): 'user', not 'all': the system triggers of the foreign key of
  // application_draft can be turned off only by a superuser.
  sql: 'alter table application disable trigger user; alter table audit_event disable trigger audit_stamp;',
  problems: [
    { table_name: 'application', problem: 'audit_delete_guard' },
    { table_name: 'application', problem: 'audit_row' },
    { table_name: 'application', problem: 'audit_truncate' },
    { table_name: 'audit_event', problem: 'audit_stamp' },
  ],
  detail: '',
};
const NO_CHANGE: BrokenState = {
  file: '9232_test_no_change',
  sql: 'select 1',
  problems: [],
  detail: '',
};

// A foreign key that references audit_change adds internal triggers to audit_change. They are
// not extra triggers of the audit log. The new table has no audit trigger yet (no runner here).
const FOREIGN_KEY_TO_AUDIT: BrokenState = {
  file: '9242_test_foreign_key_to_audit',
  sql: 'create table t_ref (change_id bigint references audit_change (id));',
  problems: [
    { table_name: 't_ref', problem: 'audit_delete_guard' },
    { table_name: 't_ref', problem: 'audit_row' },
    { table_name: 't_ref', problem: 'audit_truncate' },
  ],
  detail: '',
};

// R1-06: the check compares a digest of the full body of audit_record_change() (white space made
// 1 space), and the header (security definer, the settings). Each other change of the body or
// of the header is the problem redaction_list_changed; a change of white space only is no
// problem.
const RECORD_CHANGE_PROBLEM = [
  { table_name: 'audit_record_change', problem: 'redaction_list_changed' },
];
// R1-12: the states are on a drive database. A drive keeps the redaction list of 0006, so the body
// of that list is the valid body there.
const DRIVE_LIST = REDACTION_LISTS.find((l) => l.migration === ADMIN_LOGIN_DRIVE_MIGRATION);
const DRIVE_SOURCE = auditRecordChangeSource(DRIVE_LIST?.columns, DRIVE_LIST?.logins);
const RECORD_CHANGE_HEAD = `create or replace function audit_record_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
  set extra_float_digits = 1 as $$`;

// The text from `first` to the end of `last` on 1 line behind a line comment: PL/pgSQL does not run
// it. If the line before is a comment, the text goes onto that line (no new characters);
// else a new `--` comes before it.
function behindComment(source: string, first: string, last: string): string {
  const start = source.indexOf(first);
  const end = source.indexOf(last, start) + last.length;
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const block = source.slice(start, end).replace(/[ \t\n\r\f\v]+/g, ' ');
  const before = source.slice(0, start).replace(/[ \t]*\n[ \t]*$/, '');
  const lastLine = before.slice(before.lastIndexOf('\n') + 1);
  const join = lastLine.includes('--') ? ' ' : '\n  -- ';
  return `${before}${join}${block}${source.slice(end)}`;
}
const RECORD_CHANGE_LOOP_IN_COMMENT: BrokenState = {
  file: '9250_test_record_change_loop_in_comment',
  sql: `${RECORD_CHANGE_HEAD}${behindComment(DRIVE_SOURCE, 'for v_column in', 'end loop;')}$$;`,
  problems: RECORD_CHANGE_PROBLEM,
  detail: '',
};
const RECORD_CHANGE_INSERT_IN_COMMENT: BrokenState = {
  file: '9251_test_record_change_insert_in_comment',
  sql: `${RECORD_CHANGE_HEAD}${behindComment(DRIVE_SOURCE, 'select pg_catalog.jsonb_object_agg', 'return null;')}$$;`,
  problems: RECORD_CHANGE_PROBLEM,
  detail: '',
};
const RECORD_CHANGE_NOT_DEFINER: BrokenState = {
  file: '9252_test_record_change_not_definer',
  sql: `${RECORD_CHANGE_HEAD.replace(' security definer', '')}${DRIVE_SOURCE}$$;`,
  problems: RECORD_CHANGE_PROBLEM,
  detail: '',
};
const RECORD_CHANGE_OTHER_PATH: BrokenState = {
  file: '9253_test_record_change_other_path',
  sql: `${RECORD_CHANGE_HEAD.replace('search_path = public, pg_temp', 'search_path = pg_temp, public')}${DRIVE_SOURCE}$$;`,
  problems: RECORD_CHANGE_PROBLEM,
  detail: '',
};
const RECORD_CHANGE_EDITED: BrokenState = {
  file: '9248_test_record_change_edited',
  sql: `${RECORD_CHANGE_HEAD}${DRIVE_SOURCE}-- edited\n$$;`,
  problems: RECORD_CHANGE_PROBLEM,
  detail: '',
};
const RECORD_CHANGE_SPACES: BrokenState = {
  file: '9249_test_record_change_spaces',
  sql: `${RECORD_CHANGE_HEAD}\n\t ${DRIVE_SOURCE.replaceAll(' ', '  \t')}\n\n$$;`,
  problems: [],
  detail: '',
};

const STATES = [
  NO_CHANGE,
  RECORD_CHANGE_EDITED,
  RECORD_CHANGE_SPACES,
  RECORD_CHANGE_LOOP_IN_COMMENT,
  RECORD_CHANGE_INSERT_IN_COMMENT,
  RECORD_CHANGE_NOT_DEFINER,
  RECORD_CHANGE_OTHER_PATH,
  FOREIGN_KEY_TO_AUDIT,
  DISABLE_ALL,
  WRONG_KEY,
  ...DRIVE_BROKEN.filter((s) => s.file !== REPLACES_CHECK),
];

// The rows of both checks after the state text, as the owner role, in one rolled back transaction.
async function bothChecks(state: BrokenState): Promise<{ runner: Problem[]; fn: Problem[] }> {
  const trx = await db.startTransaction().execute();
  try {
    await sql`set local role prb_owner`.execute(trx);
    await executeMigrationSql(trx, { name: state.file, checksum: '', sql: state.sql });
    const runner = await auditTriggerProblems(trx);
    const fn = await sql<Problem>`select table_name, problem from audit_trigger_problems()`.execute(
      trx,
    );
    return { runner, fn: fn.rows };
  } finally {
    await trx.rollback().execute();
  }
}

describe('the trigger check', () => {
  it.each(STATES)(
    'TC-R1-03-31 the runner query and audit_trigger_problems() agree: $file',
    async (state) => {
      const { runner, fn } = await bothChecks(state);
      expect(runner).toEqual(state.problems);
      expect(fn).toEqual(runner);
    },
  );
});
