// One Kysely instance (one pool) for each drive database, made when the drive is first used.
import { kyselyTraceLog } from '@prb/telemetry';
import {
  Kysely,
  PostgresDialect,
  type AbortableOperationOptions,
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
import type { DriveConnectionsConfig } from './config.js';
import {
  createPool,
  isUnavailable,
  openDatabase,
  parseConnectionUrl,
  type ConnectionTarget,
} from './connection.js';
import { DriveNotFoundError, DriveNotReadyError, DriveUnavailableError } from './errors.js';
import { ADMIN_LOGIN_DRIVE_MIGRATION, driveDatabaseName } from './names.js';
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

type Control = Parameters<NonNullable<DatabaseConnection['cancelQuery']>>[0];
type Compile = QueryCompiler['compileQuery'];

class GuardedConnection implements DatabaseConnection {
  readonly inner: DatabaseConnection;
  // Kysely looks for these 3 methods to find out what the connection can do: only a method
  // that the inner connection has is set.
  cancelQuery?: (control: Control) => Promise<void>;
  killSession?: (control: Control) => Promise<void>;
  collectSessionInfo?: () => Promise<void>;

  constructor(inner: DatabaseConnection) {
    this.inner = inner;
    const cancel = inner.cancelQuery?.bind(inner);
    if (cancel) this.cancelQuery = (control) => guard(() => cancel(control));
    const kill = inner.killSession?.bind(inner);
    if (kill) this.killSession = (control) => guard(() => kill(control));
    const collect = inner.collectSessionInfo?.bind(inner);
    if (collect) this.collectSessionInfo = () => guard(() => collect());
  }

  executeQuery<R>(
    compiledQuery: CompiledQuery,
    options?: AbortableOperationOptions,
  ): Promise<QueryResult<R>> {
    return guard(() => this.inner.executeQuery<R>(compiledQuery, options));
  }

  async *streamQuery<R>(
    compiledQuery: CompiledQuery,
    chunkSize: number,
    options?: AbortableOperationOptions,
  ): AsyncIterableIterator<QueryResult<R>> {
    try {
      yield* this.inner.streamQuery<R>(compiledQuery, chunkSize, options);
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

  init(options?: AbortableOperationOptions): Promise<void> {
    return guard(() => this.#inner.init(options));
  }

  async acquireConnection(options?: AbortableOperationOptions): Promise<DatabaseConnection> {
    const inner = await guard(() => this.#inner.acquireConnection(options));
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

  // The dialect of this package is the PostgreSQL dialect, which has the 3 savepoint methods.
  savepoint(connection: DatabaseConnection, name: string, compile: Compile): Promise<void> {
    return guard(() => this.#savepointMethod('savepoint')(this.#unwrap(connection), name, compile));
  }

  rollbackToSavepoint(
    connection: DatabaseConnection,
    name: string,
    compile: Compile,
  ): Promise<void> {
    return guard(() =>
      this.#savepointMethod('rollbackToSavepoint')(this.#unwrap(connection), name, compile),
    );
  }

  releaseSavepoint(connection: DatabaseConnection, name: string, compile: Compile): Promise<void> {
    return guard(() =>
      this.#savepointMethod('releaseSavepoint')(this.#unwrap(connection), name, compile),
    );
  }

  #savepointMethod(
    method: 'savepoint' | 'rollbackToSavepoint' | 'releaseSavepoint',
  ): (connection: DatabaseConnection, name: string, compile: Compile) => Promise<void> {
    const fn = this.#inner[method]?.bind(this.#inner);
    if (!fn) throw new Error(`The \`${method}\` method is not supported by this driver`);
    return fn;
  }

  releaseConnection(
    connection: DatabaseConnection,
    options?: AbortableOperationOptions,
  ): Promise<void> {
    return this.#inner.releaseConnection(this.#unwrap(connection), options);
  }

  destroy(options?: AbortableOperationOptions): Promise<void> {
    return this.#inner.destroy(options);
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
  const dialect = new PostgresDialect({ pool: createPool(target, poolMax) });
  // log: a PostgreSQL client span for each query in a span of a telemetry handle (R1-40).
  return new Kysely<DriveDatabase>({ dialect: new GuardedDialect(dialect), log: kyselyTraceLog() });
}

// R1-117: the audit functions of a drive before ADMIN_LOGIN_DRIVE_MIGRATION do not know prb_admin: a
// write of this login with no actor context would pass. Such a drive (`migrate` stopped before it)
// is not ready for prb_admin. The names compare in byte order, as in the migration runner.
function isClosedFor(user: string, row: DriveRegistryRow): boolean {
  return user === 'prb_admin' && (row.schemaVersion ?? '') < ADMIN_LOGIN_DRIVE_MIGRATION;
}

export function createDriveConnections(config: DriveConnectionsConfig): DriveConnections {
  // The login and the password of every drive come from the setting, never from a table.
  const central = parseConnectionUrl(config.centralDatabaseUrl);
  const centralDb = openDatabase<CentralDatabase>(central, 2);
  return new DriveConnections({
    lookup: (code) => findDrive(centralDb, code),
    create: (row) => {
      if (isClosedFor(central.user, row)) {
        return Promise.reject(new DriveNotReadyError(row.driveCode));
      }
      return Promise.resolve(
        openDriveDatabase(
          { ...central, host: row.host, port: row.port, database: row.databaseName },
          config.drivePoolMax,
        ),
      );
    },
    close: () => centralDb.destroy(),
  });
}
