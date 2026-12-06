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
