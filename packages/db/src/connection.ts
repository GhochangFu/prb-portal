// One Kysely instance on one PostgreSQL database. Only src code in this package uses it.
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

export function openDatabase<T>(target: ConnectionTarget, poolMax: number): Kysely<T> {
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
  return new Kysely<T>({ dialect: new PostgresDialect({ pool }) });
}
