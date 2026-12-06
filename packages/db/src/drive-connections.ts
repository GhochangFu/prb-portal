// One Kysely instance (one pool) for each drive database, made when the drive is first used.
import {
  Kysely,
  PostgresDialect,
  type CompiledQuery,
  type DatabaseConnection,
  type DatabaseIntrospector,
  type Dialect,
  type DialectAdapter,
  type Driver,
  type QueryCompiler,
  type QueryResult,
  type TransactionSettings,
} from 'kysely';
import pg from 'pg';
import type { DriveConnectionsConfig } from './config.js';
import {
  isUnavailable,
  openDatabase,
  parseConnectionUrl,
  type ConnectionTarget,
} from './connection.js';
import { DriveNotFoundError, DriveNotReadyError, DriveUnavailableError } from './errors.js';
import { driveDatabaseName } from './names.js';
import { findDrive, type DriveRegistryRow } from './registry.js';
import type { CentralDatabase, DriveDatabase } from './schema.js';

export type { DriveRegistryRow };

export interface DriveConnectionsDeps {
  lookup(code: string): Promise<DriveRegistryRow | undefined>;
  create(row: DriveRegistryRow): Promise<Kysely<DriveDatabase>>;
  close?(): Promise<void>;
}

export class DriveConnections {
  readonly #deps: DriveConnectionsDeps;
  readonly #instances = new Map<string, Promise<Kysely<DriveDatabase>>>();

  constructor(deps: DriveConnectionsDeps) {
    this.#deps = deps;
  }

  // The instance of a drive. The promise goes into the map before the first await, so 2 calls at
  // the same time share one instance.
  async get(code: string): Promise<Kysely<DriveDatabase>> {
    // Throws invalid_drive_code for a bad code, before anything else.
    driveDatabaseName(code);
    const existing = this.#instances.get(code);
    if (existing !== undefined) return await existing;
    const made = this.#make(code);
    this.#instances.set(code, made);
    // A drive that failed can exist later (a new drive): do not keep the failure.
    made.catch(() => {
      if (this.#instances.get(code) === made) this.#instances.delete(code);
    });
    return await made;
  }

  async #make(code: string): Promise<Kysely<DriveDatabase>> {
    const row = await this.#deps.lookup(code);
    if (row === undefined) throw new DriveNotFoundError(code);
    if (row.state !== 'ready') throw new DriveNotReadyError(code);
    return this.#deps.create(row);
  }

  async destroyAll(): Promise<void> {
    const all = [...this.#instances.values()];
    this.#instances.clear();
    const settled = await Promise.allSettled(all);
    for (const result of settled) {
      if (result.status === 'fulfilled') await result.value.destroy();
    }
    await this.#deps.close?.();
  }
}

async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    // The new error holds the code only: no address, no password.
    if (isUnavailable(error)) throw new DriveUnavailableError();
    throw error;
  }
}

class GuardedConnection implements DatabaseConnection {
  readonly inner: DatabaseConnection;

  constructor(inner: DatabaseConnection) {
    this.inner = inner;
  }

  executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
    return guard(() => this.inner.executeQuery<R>(compiledQuery));
  }

  async *streamQuery<R>(
    compiledQuery: CompiledQuery,
    chunkSize: number,
  ): AsyncIterableIterator<QueryResult<R>> {
    try {
      yield* this.inner.streamQuery<R>(compiledQuery, chunkSize);
    } catch (error) {
      if (isUnavailable(error)) throw new DriveUnavailableError();
      throw error;
    }
  }
}

// A Driver of the PostgreSQL dialect whose connection errors become DriveUnavailableError.
class GuardedDriver implements Driver {
  readonly #inner: Driver;
  readonly #wrapped = new WeakMap<DatabaseConnection, GuardedConnection>();

  constructor(inner: Driver) {
    this.#inner = inner;
  }

  #unwrap(connection: DatabaseConnection): DatabaseConnection {
    return connection instanceof GuardedConnection ? connection.inner : connection;
  }

  init(): Promise<void> {
    return guard(() => this.#inner.init());
  }

  async acquireConnection(): Promise<DatabaseConnection> {
    const inner = await guard(() => this.#inner.acquireConnection());
    let wrapped = this.#wrapped.get(inner);
    if (wrapped === undefined) {
      wrapped = new GuardedConnection(inner);
      this.#wrapped.set(inner, wrapped);
    }
    return wrapped;
  }

  beginTransaction(connection: DatabaseConnection, settings: TransactionSettings): Promise<void> {
    return guard(() => this.#inner.beginTransaction(this.#unwrap(connection), settings));
  }

  commitTransaction(connection: DatabaseConnection): Promise<void> {
    return guard(() => this.#inner.commitTransaction(this.#unwrap(connection)));
  }

  rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    return guard(() => this.#inner.rollbackTransaction(this.#unwrap(connection)));
  }

  releaseConnection(connection: DatabaseConnection): Promise<void> {
    return this.#inner.releaseConnection(this.#unwrap(connection));
  }

  destroy(): Promise<void> {
    return this.#inner.destroy();
  }
}

class GuardedDialect implements Dialect {
  readonly #inner: Dialect;

  constructor(inner: Dialect) {
    this.#inner = inner;
  }

  createDriver(): Driver {
    return new GuardedDriver(this.#inner.createDriver());
  }

  createQueryCompiler(): QueryCompiler {
    return this.#inner.createQueryCompiler();
  }

  createAdapter(): DialectAdapter {
    return this.#inner.createAdapter();
  }

  createIntrospector(db: Kysely<unknown>): DatabaseIntrospector {
    return this.#inner.createIntrospector(db);
  }
}

function openDriveDatabase(target: ConnectionTarget, poolMax: number): Kysely<DriveDatabase> {
  const pool = new pg.Pool({
    host: target.host,
    port: target.port,
    database: target.database,
    user: target.user,
    password: target.password,
    ...(target.ssl === undefined ? {} : { ssl: target.ssl }),
    max: poolMax,
    connectionTimeoutMillis: 5000,
  });
  // An idle client of a stopped server must not stop the process.
  pool.on('error', () => undefined);
  return new Kysely<DriveDatabase>({ dialect: new GuardedDialect(new PostgresDialect({ pool })) });
}

export function createDriveConnections(config: DriveConnectionsConfig): DriveConnections {
  // The login and the password of every drive come from the setting, never from a table.
  const central = parseConnectionUrl(config.centralDatabaseUrl);
  const centralDb = openDatabase<CentralDatabase>(central, 2);
  return new DriveConnections({
    lookup: (code) => findDrive(centralDb, code),
    create: (row) =>
      Promise.resolve(
        openDriveDatabase(
          { ...central, host: row.host, port: row.port, database: row.databaseName },
          config.drivePoolMax,
        ),
      ),
    close: () => centralDb.destroy(),
  });
}
