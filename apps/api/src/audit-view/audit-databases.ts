// The read pools of the audit log view (R1-28, planner decisions D2 and D3): the central database
// (AUDIT_READ_POOL_MAX connections) and each ready drive database (AUDIT_DRIVE_POOL_MAX
// connections). A slow read or export does not use the connections of the staff pool. The server
// of a drive comes only from a drive_database row with state 'ready' (readReadyAuditDatabases),
// never from a request value. A pool of a row that is no longer ready is closed at the next read
// of the ready rows, if the pool was made before that read started (a pool that a later read made
// stays: an older read does not close it).
//
// R1-28 gate: each connection of these pools has a statement timeout (AUDIT_READ_TIMEOUT_MS, below
// the 10 s of the console), so that a slow read does not keep running after the console gives up
// and fill the pool. An export sets AUDIT_EXPORT_STATEMENT_TIMEOUT_MS in its transaction. The
// pools of the audit jobs (@prb/audit) keep no statement timeout.
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { readReadyAuditDatabases, type AuditReadDatabase } from '@prb/audit';
import type { Kysely } from 'kysely';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';

export const AUDIT_READ_POOL_MAX = 4;
export const AUDIT_DRIVE_POOL_MAX = 2;
export const CENTRAL_NAME = 'central';
export const AUDIT_READ_TIMEOUT_MS = 8000;
export const AUDIT_EXPORT_STATEMENT_TIMEOUT_MS = 30_000;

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
  // Each drive pool with the tick of its making.
  private readonly drives = new Map<string, { pool: Kysely<unknown>; made: number }>();
  // A counter: the start of each read of the ready rows and the making of each drive pool.
  private tick = 0;

  constructor(@Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime) {}

  // The statement timeout of each connection of the read pools.
  readTimeoutMs(): number {
    return this.runtime.auditTimeouts?.readMs ?? AUDIT_READ_TIMEOUT_MS;
  }

  // The statement timeout of each statement of an export (set in its transaction).
  exportTimeoutMs(): number {
    return this.runtime.auditTimeouts?.exportMs ?? AUDIT_EXPORT_STATEMENT_TIMEOUT_MS;
  }

  // The central read pool, made at the first use.
  centralDb(): Kysely<unknown> {
    this.central ??= this.runtime.openPool(null, AUDIT_READ_POOL_MAX, this.readTimeoutMs());
    return this.central;
  }

  // The central database, then each ready drive database in "C" order of the drive code. Closes
  // each drive pool whose key is not in the list and that was made before this read started.
  async ready(): Promise<AuditReadDatabase[]> {
    this.tick += 1;
    const started = this.tick;
    const rows = await readReadyAuditDatabases(this.centralDb());
    const keys = new Set<string>();
    for (const row of rows) {
      const key = keyOf(row);
      if (key !== undefined) keys.add(key);
    }
    const stale: Kysely<unknown>[] = [];
    for (const [key, { pool, made }] of this.drives) {
      if (keys.has(key) || made > started) continue;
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
    let entry = this.drives.get(key);
    if (entry === undefined) {
      const host = row.host;
      const port = row.port;
      const database = row.database;
      this.tick += 1;
      entry = {
        pool: this.runtime.openPool(
          { host, port, database },
          AUDIT_DRIVE_POOL_MAX,
          this.readTimeoutMs(),
        ),
        made: this.tick,
      };
      this.drives.set(key, entry);
    }
    return { name, driveCode: row.driveCode, db: entry.pool };
  }

  // The keys of the open drive pools (a test reads them).
  poolKeys(): string[] {
    return [...this.drives.keys()];
  }

  async onModuleDestroy(): Promise<void> {
    const pools = [...this.drives.values()].map((entry) => entry.pool);
    this.drives.clear();
    if (this.central !== undefined) pools.push(this.central);
    this.central = undefined;
    await Promise.all(pools.map((pool) => pool.destroy()));
  }
}
