// The connection of this package to one PostgreSQL database. The same rules as the connection
// code of the database package (plan change P4): this package does not import it.
import { kyselyTraceLog } from '@prb/telemetry';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { parse } from 'pg-connection-string';

export interface ConnectionTarget {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl?: pg.ConnectionConfig['ssl'];
}

export function parseConnectionUrl(url: string): ConnectionTarget {
  const parsed = parse(url);
  const target: ConnectionTarget = {
    host: parsed.host ?? 'localhost',
    port: parsed.port ? Number(parsed.port) : 5432,
    database: parsed.database ?? '',
    user: parsed.user ?? '',
    password: parsed.password ?? '',
  };
  if (parsed.ssl !== undefined && parsed.ssl !== false) {
    if (typeof parsed.ssl === 'object') {
      const { ca, cert, key, rejectUnauthorized } = parsed.ssl;
      target.ssl = {
        ...(ca === undefined ? {} : { ca }),
        ...(cert == null ? {} : { cert }),
        ...(key === undefined ? {} : { key }),
        ...(rejectUnauthorized === undefined ? {} : { rejectUnauthorized }),
      };
    } else {
      target.ssl = true;
    }
  }
  return target;
}

// The options of a pool. statementTimeoutMs: the server ends each statement of the pool that runs
// longer (SQLSTATE 57014). Only a caller that asks for it gets it (the read pools of the audit
// log view); the default is no statement timeout.
export interface PoolOptions {
  statementTimeoutMs?: number;
}

// The one place that builds a pool: the same settings for every connection of this package.
function createPool(target: ConnectionTarget, poolMax: number, options: PoolOptions): pg.Pool {
  const pool = new pg.Pool({
    host: target.host,
    port: target.port,
    database: target.database,
    user: target.user,
    password: target.password,
    ...(target.ssl === undefined ? {} : { ssl: target.ssl }),
    max: poolMax,
    connectionTimeoutMillis: 5000,
    // The server ends a transaction that is idle for 15 minutes (for example a job that waits on a
    // store call that hangs), so that it does not keep its locks. 15 minutes is longer than a store
    // call that times out (up to about 6 minutes: 3 attempts of 120 s) and than the upload of a big
    // day. No statement timeout by default: a long link of a backlog must not fail.
    idle_in_transaction_session_timeout: 900_000,
    ...(options.statementTimeoutMs === undefined
      ? {}
      : { statement_timeout: options.statementTimeoutMs }),
  });
  // An idle client of a stopped server must not stop the process.
  pool.on('error', () => undefined);
  // Nor a client in use whose connection breaks: the pool has no error listener on it then. The
  // query of that client fails with the error.
  pool.on('connect', (client) => {
    client.on('error', () => undefined);
  });
  return pool;
}

export function openDatabase<T>(
  target: ConnectionTarget,
  poolMax: number,
  options: PoolOptions = {},
): Kysely<T> {
  // log: a PostgreSQL client span for each query in a span of a telemetry handle (R1-40).
  return new Kysely<T>({
    dialect: new PostgresDialect({ pool: createPool(target, poolMax, options) }),
    log: kyselyTraceLog(),
  });
}

const NODE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EPIPE',
]);
const SERVER_STATES = new Set(['57P01', '57P02', '57P03']);

// True when the server ended the statement at its statement timeout (or a cancel): SQLSTATE 57014.
export function isStatementTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '57014';
}

// True when the server cannot be reached or has closed the connection (not a SQL error). The same
// set as the database package.
export function isUnavailable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined;
  if (code !== undefined) {
    if (NODE_CODES.has(code) || SERVER_STATES.has(code) || code.startsWith('08')) return true;
  }
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
  // node-pg gives the last message to each query on a client whose connection broke, for example
  // the rollback of a transaction. It replaces the first error, which had the code.
  return (
    message.startsWith('Connection terminated') ||
    message.startsWith('timeout exceeded when trying to connect') ||
    message.startsWith('Client has encountered a connection error')
  );
}
