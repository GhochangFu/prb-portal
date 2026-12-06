// Opens a client for one test step and always ends it.
import pg from 'pg';
import type { World } from './world.js';

// The name of the database of a drive code (fixed test codes only).
export function driveDb(code: string): string {
  return `prb_drive_${code}`;
}

export async function withAdmin<T>(
  world: World,
  database: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = await world.admin(database);
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// A client for any server, for example the second server of a test (a superuser URL).
export async function withUrl<T>(url: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function withLogin<T>(
  world: World,
  login: { user: string; password: string },
  database: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = await world.as(login.user, login.password, database);
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

interface HistoryRow {
  name: string;
  checksum: string;
  applied_by: string;
  applied_at: Date;
}

export async function historyOf(client: pg.Client): Promise<HistoryRow[]> {
  const result = await client.query<HistoryRow>(
    'select name, checksum, applied_by, applied_at from schema_migration order by name collate "C"',
  );
  return result.rows;
}

// A role default of prb_migrator that a server can have, for the time of fn. The queries are fixed
// text. `reset all` restores the defaults also when fn fails.
export type MigratorDefault = 'repeatable read' | 'datestyle ISO, DMY';

export async function withMigratorDefault<T>(
  world: World,
  setting: MigratorDefault,
  fn: () => Promise<T>,
): Promise<T> {
  await withAdmin(world, 'postgres', async (client) => {
    if (setting === 'repeatable read') {
      await client.query(
        "alter role prb_migrator set default_transaction_isolation = 'repeatable read'",
      );
    } else {
      await client.query("alter role prb_migrator set datestyle = 'ISO, DMY'");
    }
  });
  try {
    return await fn();
  } finally {
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('alter role prb_migrator reset all');
    });
  }
}

// Waits until a session of `user` runs `select pg_sleep(...)`. With `terminate`, an admin then ends
// that session (pg_terminate_backend).
export async function waitForSleeper(world: World, user: string, terminate = false): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    const found = await withAdmin(world, 'postgres', async (client) => {
      const result = await client.query<{ pid: number }>(
        "select pid from pg_stat_activity where usename = $1 and state = 'active' and query like 'select pg_sleep%'",
        [user],
      );
      if (terminate) {
        for (const row of result.rows) {
          await client.query('select pg_terminate_backend($1)', [row.pid]);
        }
      }
      return result.rows.length > 0;
    });
    if (found) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('no session ran pg_sleep');
}

// The number of sessions that connected to each drive database since the server started
// (pg_stat_database). A database that exists is listed also with 0 sessions.
export async function driveSessions(world: World): Promise<Record<string, number>> {
  return withAdmin(world, 'postgres', async (client) => {
    const result = await client.query<{ datname: string; sessions: number }>(
      "select datname, sessions::int as sessions from pg_stat_database where datname like 'prb_drive_%' order by datname",
    );
    return Object.fromEntries(result.rows.map((row) => [row.datname, row.sessions]));
  });
}
