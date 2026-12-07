// SQL helpers of the tests. A name goes into SQL only through sql.id() (design §16).
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';

export async function dropDatabase(db: Kysely<unknown>, name: string): Promise<void> {
  await sql`drop database ${sql.id(name)} with (force)`.execute(db);
}

// Drops each database prb_* of the server that the superuser URL points to.
export async function dropPrbDatabases(adminUrl: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: adminUrl, max: 1 });
  pool.on('error', () => undefined);
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  try {
    const names = await sql<{
      datname: string;
    }>`select datname from pg_database where datname like 'prb\_%'`.execute(db);
    for (const row of names.rows) {
      await dropDatabase(db, row.datname);
    }
  } finally {
    await db.destroy();
  }
}

// Makes a login with a password that the test made at run time. `create role` takes no
// parameter, so the values go in as parameters of set_config, and a fixed DO block quotes them
// with format() (%I for the names, %L for the password).
export async function createLogin(
  admin: pg.Client,
  login: { user: string; password: string },
  inRole?: string,
): Promise<void> {
  await admin.query(
    "select set_config('prb_test.login_user', $1, false), set_config('prb_test.login_password', $2, false), set_config('prb_test.login_role', $3, false)",
    [login.user, login.password, inRole ?? ''],
  );
  await admin.query(
    "do $$ begin execute format('create role %I login password %L', current_setting('prb_test.login_user'), current_setting('prb_test.login_password')) || case when current_setting('prb_test.login_role') = '' then '' else format(' in role %I', current_setting('prb_test.login_role')) end; end $$",
  );
  await admin.query("select set_config('prb_test.login_password', '', false)");
}
