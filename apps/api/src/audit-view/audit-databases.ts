// The read pools of the audit log view (R1-28, planner decisions D2 and D3): the central database
// (AUDIT_READ_POOL_MAX connections) and each ready drive database (AUDIT_DRIVE_POOL_MAX
// connections). A slow read or export does not use the connections of the staff pool. The server
// of a drive comes only from a drive_database row with state 'ready' (readReadyAuditDatabases),
// never from a request value. A pool of a row that is no longer ready is retired at the next read
// of the ready rows, if the pool was made before that read started (a pool that a later read made
// stays: an older read does not close it).
//
// R1-28 review: a retired pool is closed in the background, never in the request path, and only
// when the last request that got it from resolve() has released it (a count of users), so that no
// request uses a destroyed driver. An error of the close is 1 log line (no host).
//
// R1-28 gate: each connection of these pools has a statement timeout (AUDIT_READ_TIMEOUT_MS, below
// the 10 s of the console), so that a slow read does not keep running after the console gives up
// and fill the pool. An export sets AUDIT_EXPORT_STATEMENT_TIMEOUT_MS in its transaction. The
// pools of the audit jobs (@prb/audit) keep no statement timeout.
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { errorFields, readReadyAuditDatabases, type AuditReadDatabase } from '@prb/audit';
import { LOGGER } from '@prb/http';
import type { Kysely } from 'kysely';
import type { Logger } from 'pino';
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
  // The end of the use of db by the request: call it once, after the last statement.
  release(): void;
}

// A drive pool, the tick of its making, its count of users and whether it is retired.
interface DrivePool {
  pool: Kysely<unknown>;
  made: number;
  users: number;
  retired: boolean;
}

function noRelease(): void {
  // The central pool is never retired.
}

// The key of the pool of a drive row: <database>|<host>|<port>.
function keyOf(row: AuditReadDatabase): string | undefined {
  if (row.driveCode === null || row.host === null || row.port === null) return undefined;
  return `${row.database}|${row.host}|${String(row.port)}`;
}

@Injectable()
export class AuditReadDatabases implements OnModuleDestroy {
  private central: Kysely<unknown> | undefined;
  // Each drive pool of a ready row.
  private readonly drives = new Map<string, DrivePool>();
  // The retired pools that a request still uses.
  private readonly retiring = new Set<DrivePool>();
  // A counter: the start of each read of the ready rows and the making of each drive pool.
  private tick = 0;

  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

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

  // The central database, then each ready drive database in "C" order of the drive code. Retires
  // each drive pool whose key is not in the list and that was made before this read started: it
  // closes in the background now (no user) or at the release of its last user. No wait here.
  async ready(): Promise<AuditReadDatabase[]> {
    this.tick += 1;
    const started = this.tick;
    const rows = await readReadyAuditDatabases(this.centralDb());
    const keys = new Set<string>();
    for (const row of rows) {
      const key = keyOf(row);
      if (key !== undefined) keys.add(key);
    }
    for (const [key, entry] of this.drives) {
      if (keys.has(key) || entry.made > started) continue;
      this.drives.delete(key);
      entry.retired = true;
      if (entry.users === 0) this.close(entry.pool);
      else this.retiring.add(entry);
    }
    return rows;
  }

  // Closes a pool in the background: the request does not wait for it, and an error is 1 log line.
  private close(pool: Kysely<unknown>): void {
    pool.destroy().catch((error: unknown) => {
      this.logger.warn(
        { event: 'audit_view_pool_close_error', ...errorFields(error) },
        'audit read pool close error',
      );
    });
  }

  // The end of 1 use of a drive pool. The last user of a retired pool closes it.
  private release(entry: DrivePool): void {
    entry.users -= 1;
    if (entry.retired && entry.users === 0 && this.retiring.delete(entry)) this.close(entry.pool);
  }

  // The names for the answer: 'central', then the ready drive codes.
  async names(): Promise<string[]> {
    return (await this.ready()).map((row) => row.driveCode ?? CENTRAL_NAME);
  }

  // 'central': the central read pool. A ready drive code: its pool. Else undefined.
  async resolve(name: string): Promise<AuditSourceDb | undefined> {
    if (name === CENTRAL_NAME) {
      return { name, driveCode: null, db: this.centralDb(), release: noRelease };
    }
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
        users: 0,
        retired: false,
      };
      this.drives.set(key, entry);
    }
    const used = entry;
    used.users += 1;
    let released = false;
    return {
      name,
      driveCode: row.driveCode,
      db: used.pool,
      release: () => {
        if (released) return;
        released = true;
        this.release(used);
      },
    };
  }

  // The keys of the open drive pools (a test reads them).
  poolKeys(): string[] {
    return [...this.drives.keys()];
  }

  async onModuleDestroy(): Promise<void> {
    const pools = [...this.drives.values(), ...this.retiring].map((entry) => entry.pool);
    this.drives.clear();
    this.retiring.clear();
    if (this.central !== undefined) pools.push(this.central);
    this.central = undefined;
    await Promise.all(pools.map((pool) => pool.destroy()));
  }
}
