// Opens a client for one test step and always ends it.
import type pg from 'pg';
import type { AuditWorld } from './world.js';

export interface Login {
  user: string;
  password: string;
}

// The name of the database of a drive code (fixed test codes only).
export function driveDb(code: string): string {
  return `prb_drive_${code}`;
}

export async function withAdmin<T>(
  world: AuditWorld,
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

export async function withLogin<T>(
  world: AuditWorld,
  login: Login,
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
