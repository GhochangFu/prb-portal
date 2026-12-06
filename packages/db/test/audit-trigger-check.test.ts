// R1-03: the trigger check of the migration runner (a fixed query in TypeScript) and the database
// function audit_trigger_problems() give the same rows for each broken state (TC-R1-03-31). Each
// state is applied in a transaction that is rolled back.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditTriggerProblems } from '../src/audit-triggers.js';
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
  sql: 'alter table application disable trigger all; alter table audit_event disable trigger audit_stamp;',
  problems: [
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

const STATES = [
  NO_CHANGE,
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
