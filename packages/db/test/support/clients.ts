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
