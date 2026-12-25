// The 7 roles and the central database (design §16: the application login is not the owner).
// This file writes nothing to stdout, stderr or a logger, and passwords reach PostgreSQL only as
// parameters.
import { ConfigError } from '@prb/config';
import { type Kysely, sql } from 'kysely';
import { openDatabase, parseConnectionUrl } from './connection.js';
import { sqlStateOf } from './migration-runner.js';

export interface RolePasswords {
  PRB_MIGRATOR_PASSWORD: string;
  PRB_APP_PASSWORD: string;
  PRB_ADMIN_PASSWORD: string; // the login of the admin group of the API (R1-117)
  PRB_OTP_DIR_PASSWORD: string; // the login of the recipient directory of apps/otp
  PRB_RECORDER_PASSWORD: string; // the login of the process that records a version (R1-108)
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
    await sql`do $$ begin
      if not exists (select from pg_roles where rolname = 'prb_admin') then
        create role prb_admin login;
      end if;
    end $$`.execute(db);
    // The login of the recipient directory of apps/otp (R1-06, owner answer Q2). Central migration
    // 0007 gives it EXECUTE on candidate_has_mobile(text) only.
    await sql`do $$ begin
      if not exists (select from pg_roles where rolname = 'prb_otp_dir') then
        create role prb_otp_dir login;
      end if;
    end $$`.execute(db);
    // The login of the process that records a version (R1-108). It has no membership. Central
    // migration 0038 gives it only the rights that the process needs.
    await sql`do $$ begin
      if not exists (select from pg_roles where rolname = 'prb_recorder') then
        create role prb_recorder login;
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
    await sql`alter role prb_admin login nosuperuser nocreatedb nocreaterole noreplication nobypassrls`.execute(
      db,
    );
    await sql`alter role prb_otp_dir login nosuperuser nocreatedb nocreaterole noreplication nobypassrls`.execute(
      db,
    );
    await sql`alter role prb_recorder login nosuperuser nocreatedb nocreaterole noreplication nobypassrls`.execute(
      db,
    );
    await sql`grant prb_owner to prb_migrator`.execute(db);
    // Least privilege (design §16): a project role has only 2 memberships, prb_migrator in prb_owner
    // and prb_admin in prb_app (below). Any other membership (an earlier setup, a grant by hand) is
    // removed, for each grantor. The names come from pg_auth_members and are quoted with %I.
    // R1-117: prb_admin has each right of prb_app, in each database of the server and also from
    // later migrations. A right of the admin group only is a grant to prb_admin. The membership is
    // made again in the same statement, so a running admin group does not lose a right, and no
    // other grantor or option (SET ROLE, ADMIN) stays.
    await sql`do $$ declare m record; begin
      for m in
        select r.rolname as role, u.rolname as member, g.rolname as grantor
          from pg_auth_members a
          join pg_roles r on r.oid = a.roleid
          join pg_roles u on u.oid = a.member
          join pg_roles g on g.oid = a.grantor
         where u.rolname in ('prb_owner', 'prb_read', 'prb_migrator', 'prb_app', 'prb_admin', 'prb_otp_dir', 'prb_recorder')
           and not (u.rolname = 'prb_migrator' and r.rolname = 'prb_owner')
      loop
        execute format('revoke %I from %I granted by %I cascade', m.role, m.member, m.grantor);
      end loop;
      grant prb_app to prb_admin with inherit true, set false, admin false;
    end $$`.execute(db);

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
      await sql`select set_config('prb.admin_password', ${passwords.PRB_ADMIN_PASSWORD}, true)`.execute(
        trx,
      );
      await sql`select set_config('prb.otp_dir_password', ${passwords.PRB_OTP_DIR_PASSWORD}, true)`.execute(
        trx,
      );
      await sql`select set_config('prb.recorder_password', ${passwords.PRB_RECORDER_PASSWORD}, true)`.execute(
        trx,
      );
      await sql`do $$ begin
        execute format('alter role prb_migrator password %L', current_setting('prb.migrator_password'));
        execute format('alter role prb_app password %L', current_setting('prb.app_password'));
        execute format('alter role prb_admin password %L', current_setting('prb.admin_password'));
        execute format('alter role prb_otp_dir password %L', current_setting('prb.otp_dir_password'));
        execute format('alter role prb_recorder password %L', current_setting('prb.recorder_password'));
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
        if (sqlStateOf(error) !== '42P04') throw error;
      }
    }
    await sql`revoke all on database prb_central from public`.execute(db);
    await sql`grant connect on database prb_central to prb_app`.execute(db);
    await sql`grant connect on database prb_central to prb_otp_dir`.execute(db);
    await sql`grant connect on database prb_central to prb_recorder`.execute(db);
  } catch (error) {
    failure = sqlStateOf(error) ?? 'none';
  } finally {
    await db?.destroy();
  }
  // The message of the driver can hold a statement or a value: do not copy it.
  if (failure !== undefined) throw new Error(`bootstrap_failed (SQLSTATE ${failure})`);
}
