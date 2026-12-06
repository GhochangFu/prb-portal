// The 4 roles and the central database (design §16: the application login is not the owner).
// This file writes nothing to stdout, stderr or a logger, and passwords reach PostgreSQL only as
// parameters.
import { ConfigError } from '@prb/config';
import { type Kysely, sql } from 'kysely';
import { openDatabase, parseConnectionUrl } from './connection.js';

export interface RolePasswords {
  PRB_MIGRATOR_PASSWORD: string;
  PRB_APP_PASSWORD: string;
}

function sqlState(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
  }
  return 'none';
}

export async function bootstrapRoles(adminUrl: string, passwords: RolePasswords): Promise<void> {
  const empty = (Object.keys(passwords) as (keyof RolePasswords)[]).filter(
    (name) => passwords[name] === '',
  );
  if (empty.length > 0) throw new ConfigError(empty);

  let failure: string | undefined;
  let db: Kysely<unknown> | undefined;
  try {
    db = openDatabase<unknown>(parseConnectionUrl(adminUrl), 1);
    await sql`do $$ begin
      if not exists (select from pg_roles where rolname = 'prb_owner') then
        create role prb_owner nologin;
      end if;
    end $$`.execute(db);
    await sql`do $$ begin
      if not exists (select from pg_roles where rolname = 'prb_read') then
        create role prb_read nologin;
      end if;
    end $$`.execute(db);
    await sql`do $$ begin
      if not exists (select from pg_roles where rolname = 'prb_migrator') then
        create role prb_migrator login;
      end if;
    end $$`.execute(db);
    await sql`do $$ begin
      if not exists (select from pg_roles where rolname = 'prb_app') then
        create role prb_app login;
      end if;
    end $$`.execute(db);

    await sql`alter role prb_owner nologin nosuperuser nocreatedb nocreaterole noreplication nobypassrls`.execute(
      db,
    );
    await sql`alter role prb_read nologin nosuperuser nocreatedb nocreaterole noreplication nobypassrls`.execute(
      db,
    );
    await sql`alter role prb_migrator login nosuperuser createdb nocreaterole noreplication nobypassrls`.execute(
      db,
    );
    await sql`alter role prb_app login nosuperuser nocreatedb nocreaterole noreplication nobypassrls`.execute(
      db,
    );
    await sql`grant prb_owner to prb_migrator`.execute(db);

    // ALTER ROLE takes no parameter: the passwords go in as parameters of set_config, then format
    // %L quotes them inside the server. The settings are local to the transaction. When ALTER ROLE
    // fails (for example a password policy), the server log would name the statement with the
    // password in its CONTEXT line: the handler raises a new error with the SQLSTATE only.
    // `others` does not cover query_canceled (a statement timeout or a cancel): it is named too.
    await db.transaction().execute(async (trx) => {
      await sql`set local log_statement = 'none'`.execute(trx);
      await sql`set local log_min_duration_statement = -1`.execute(trx);
      await sql`select set_config('prb.migrator_password', ${passwords.PRB_MIGRATOR_PASSWORD}, true)`.execute(
        trx,
      );
      await sql`select set_config('prb.app_password', ${passwords.PRB_APP_PASSWORD}, true)`.execute(
        trx,
      );
      await sql`do $$ begin
        execute format('alter role prb_migrator password %L', current_setting('prb.migrator_password'));
        execute format('alter role prb_app password %L', current_setting('prb.app_password'));
      exception when others or query_canceled then
        raise exception using errcode = sqlstate, message = 'alter role failed';
      end $$`.execute(trx);
    });

    const existing = await sql<{
      found: number;
    }>`select 1 as found from pg_database where datname = 'prb_central'`.execute(db);
    if (existing.rows.length === 0) {
      try {
        await sql`create database prb_central owner prb_owner encoding 'UTF8' template template0`.execute(
          db,
        );
      } catch (error) {
        // 42P04: a parallel call made it.
        if (sqlState(error) !== '42P04') throw error;
      }
    }
    await sql`revoke all on database prb_central from public`.execute(db);
    await sql`grant connect on database prb_central to prb_app`.execute(db);
  } catch (error) {
    failure = sqlState(error);
  } finally {
    await db?.destroy();
  }
  // The message of the driver can hold a statement or a value: do not copy it.
  if (failure !== undefined) throw new Error(`bootstrap_failed (SQLSTATE ${failure})`);
}
