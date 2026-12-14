// The read pools of the audit log view (R1-28, planner decisions D2 and D3): the central database
// (AUDIT_READ_POOL_MAX connections) and each ready drive database (AUDIT_DRIVE_POOL_MAX
// connections). A slow read or export does not use the connections of the staff pool. The server
// of a drive comes only from a drive_database row with state 'ready' (readReadyAuditDatabases),
// never from a request value. A pool of a row that is no longer ready is closed at the next read
// of the ready rows.
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { readReadyAuditDatabases, type AuditReadDatabase } from '@prb/audit';
import type { Kysely } from 'kysely';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';

export const AUDIT_READ_POOL_MAX = 4;
export const AUDIT_DRIVE_POOL_MAX = 2;
export const CENTRAL_NAME = 'central';

export interface AuditSourceDb {
  name: string; // 'central' or the drive code
  driveCode: string | null;
  db: Kysely<unknown>;
}

// The key of the pool of a drive row: <database>|<host>|<port>.
function keyOf(row: AuditReadDatabase): string | undefined {
  if (row.driveCode === null || row.host === null || row.port === null) return undefined;
  return `${row.database}|${row.host}|${String(row.port)}`;
}

@Injectable()
export class AuditReadDatabases implements OnModuleDestroy {
  private central: Kysely<unknown> | undefined;
  private readonly drives = new Map<string, Kysely<unknown>>();

  constructor(@Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime) {}

  // The central read pool, made at the first use.
  centralDb(): Kysely<unknown> {
    this.central ??= this.runtime.openPool(null, AUDIT_READ_POOL_MAX);
    return this.central;
  }

  // The central database, then each ready drive database in "C" order of the drive code. Closes
  // each drive pool whose key is not in the list.
  async ready(): Promise<AuditReadDatabase[]> {
    const rows = await readReadyAuditDatabases(this.centralDb());
    const keys = new Set<string>();
    for (const row of rows) {
      const key = keyOf(row);
      if (key !== undefined) keys.add(key);
    }
    const stale: Kysely<unknown>[] = [];
    for (const [key, pool] of this.drives) {
      if (keys.has(key)) continue;
      this.drives.delete(key);
      stale.push(pool);
    }
    await Promise.all(stale.map((pool) => pool.destroy()));
    return rows;
  }

  // The names for the answer: 'central', then the ready drive codes.
  async names(): Promise<string[]> {
    return (await this.ready()).map((row) => row.driveCode ?? CENTRAL_NAME);
  }

  // 'central': the central read pool. A ready drive code: its pool. Else undefined.
  async resolve(name: string): Promise<AuditSourceDb | undefined> {
    if (name === CENTRAL_NAME) return { name, driveCode: null, db: this.centralDb() };
    const row = (await this.ready()).find(
      (one) => one.driveCode !== null && one.driveCode === name,
    );
    const key = row === undefined ? undefined : keyOf(row);
    if (row === undefined || key === undefined || row.host === null || row.port === null) {
      return undefined;
    }
    let pool = this.drives.get(key);
    if (pool === undefined) {
      const host = row.host;
      const port = row.port;
      const database = row.database;
      pool = this.runtime.openPool({ host, port, database }, AUDIT_DRIVE_POOL_MAX);
      this.drives.set(key, pool);
    }
    return { name, driveCode: row.driveCode, db: pool };
  }

  // The keys of the open drive pools (a test reads them).
  poolKeys(): string[] {
    return [...this.drives.keys()];
  }

  async onModuleDestroy(): Promise<void> {
    const pools = [...this.drives.values()];
    this.drives.clear();
    if (this.central !== undefined) pools.push(this.central);
    this.central = undefined;
    await Promise.all(pools.map((pool) => pool.destroy()));
  }
}
