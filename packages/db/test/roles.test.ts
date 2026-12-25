import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { testPassword } from '@prb/testing';
import { ConfigError } from '@prb/config';
import { bootstrapRoles, runCli } from '../src/index.js';
import { recordIo } from './support/cli-io.js';
import { withUrl } from './support/clients.js';
import { startConfiguredServer, type ConfiguredServer } from './support/configured-server.js';
import { ROLE_ATTRIBUTES } from './support/roles.js';
import {
  APP_PASSWORD,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  startWorld,
  type World,
} from './support/world.js';

// A second app password, made at run time as the others (no password text in the repository).
const NEW_APP_PASSWORD = testPassword('app-new');

async function roleRows(admin: pg.Client): Promise<unknown[]> {
  const result = await admin.query(
    "select rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls from pg_roles where rolname like 'prb\\_%' order by rolname",
  );
  const rows: unknown[] = result.rows;
  return rows;
}

describe('bootstrapRoles', () => {
  let world: World;

  beforeAll(async () => {
    world = await startWorld();
  });

  afterAll(async () => {
    await world.stop();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('TC-R1-02-01 makes the 4 roles and the central database on a new server', async () => {
    // Given: a new server. Remove any state of another test, then check no project role exists.
    await world.reset();
    const admin = await world.admin('postgres');
    try {
      await admin.query(
        'drop role if exists prb_migrator, prb_app, prb_admin, prb_otp_dir, prb_recorder, prb_owner, prb_read',
      );
      const before = await admin.query("select rolname from pg_roles where rolname like 'prb\\_%'");
      expect(before.rows).toEqual([]);

      await bootstrapRoles(world.adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      });

      expect(await roleRows(admin)).toEqual(ROLE_ATTRIBUTES);
      const member = await admin.query(
        "select pg_has_role('prb_migrator', 'prb_owner', 'MEMBER') as m",
      );
      expect(member.rows).toEqual([{ m: true }]);
      const db = await admin.query(
        "select pg_get_userbyid(datdba) as owner, pg_encoding_to_char(encoding) as enc from pg_database where datname = 'prb_central'",
      );
      expect(db.rows).toEqual([{ owner: 'prb_owner', enc: 'UTF8' }]);
      const app = await world.as('prb_app', APP_PASSWORD, 'prb_central');
      try {
        const who = await app.query('select current_user as u');
        expect(who.rows).toEqual([{ u: 'prb_app' }]);
      } finally {
        await app.end();
      }
    } finally {
      await admin.end();
    }
  });

  it('TC-R1-02-51 bootstrap removes every other role membership of the project roles', async () => {
    await world.stateR();
    const admin = await world.admin('postgres');
    try {
      // Memberships that an earlier setup or a person gave by hand.
      await admin.query('grant prb_owner, pg_read_all_data to prb_app');
      await admin.query('grant pg_read_all_data to prb_read, prb_migrator, prb_owner');
      await admin.query('grant prb_read, pg_read_all_data to prb_otp_dir');

      await bootstrapRoles(world.adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      });

      const members = await admin.query<{ member: string; role: string }>(
        "select m.rolname as member, r.rolname as role from pg_auth_members a join pg_roles m on m.oid = a.member join pg_roles r on r.oid = a.roleid where m.rolname like 'prb\\_%' order by 1, 2",
      );
      expect(members.rows).toEqual([
        { member: 'prb_admin', role: 'prb_app' },
        { member: 'prb_migrator', role: 'prb_owner' },
      ]);
    } finally {
      await admin.end();
    }
  });

  it('TC-R1-108-97 (login) prb_recorder is a small login with no membership and no drive database', async () => {
    await world.drives('drive_a');
    const passwords = {
      PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
      PRB_APP_PASSWORD: APP_PASSWORD,
      PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
      PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
      PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
    };
    const admin = await world.admin('postgres');
    try {
      const attributes = async (): Promise<unknown[]> =>
        (await roleRows(admin)).filter(
          (row) => (row as { rolname: string }).rolname === 'prb_recorder',
        );
      const small = {
        rolname: 'prb_recorder',
        rolcanlogin: true,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      };
      expect(await attributes()).toEqual([small]);

      // Rights that a person gave by hand: the next bootstrap removes them.
      await admin.query('alter role prb_recorder createdb createrole');
      await admin.query('grant prb_owner to prb_recorder');
      await admin.query('grant prb_recorder to prb_app');
      await bootstrapRoles(world.adminUrl, passwords);
      expect(await attributes()).toEqual([small]);
      const members = await admin.query(
        "select 1 from pg_auth_members a join pg_roles m on m.oid = a.member join pg_roles r on r.oid = a.roleid where 'prb_recorder' in (m.rolname, r.rolname)",
      );
      expect(members.rows).toEqual([]);
    } finally {
      await admin.end();
    }

    const recorder = await world.as('prb_recorder', RECORDER_PASSWORD, 'prb_central');
    try {
      expect((await recorder.query('select current_user as u')).rows).toEqual([
        { u: 'prb_recorder' },
      ]);
    } finally {
      await recorder.end();
    }
    await expect(
      world.as('prb_recorder', RECORDER_PASSWORD, 'prb_drive_drive_a'),
    ).rejects.toMatchObject({ code: '42501' });

    const empty = await bootstrapRoles(world.adminUrl, {
      ...passwords,
      PRB_RECORDER_PASSWORD: '',
    }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(empty).toBeInstanceOf(ConfigError);
    expect((empty as ConfigError).variables).toEqual(['PRB_RECORDER_PASSWORD']);
  });

  it('TC-R1-02-02 runs again, changes the password, and shows no password', async () => {
    await world.stateR();
    const output: string[] = [];
    const record = (...args: unknown[]): void => {
      for (const arg of args) output.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
    };
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk) => {
        record(chunk instanceof Uint8Array ? Buffer.from(chunk).toString() : chunk);
        return true;
      });
    }
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        record(...args);
      });
    }

    await expect(
      bootstrapRoles(world.adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      }),
    ).resolves.toBeUndefined();
    await expect(
      bootstrapRoles(world.adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: NEW_APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      }),
    ).resolves.toBeUndefined();
    vi.restoreAllMocks();

    const admin = await world.admin('postgres');
    try {
      expect(await roleRows(admin)).toEqual(ROLE_ATTRIBUTES);
    } finally {
      await admin.end();
    }
    const app = await world.as('prb_app', NEW_APP_PASSWORD, 'prb_central');
    try {
      const who = await app.query('select current_user as u');
      expect(who.rows).toEqual([{ u: 'prb_app' }]);
    } finally {
      await app.end();
    }
    await expect(world.as('prb_app', APP_PASSWORD, 'prb_central')).rejects.toMatchObject({
      code: '28P01',
    });

    const text = output.join('\n');
    for (const secret of [
      MIGRATOR_PASSWORD,
      APP_PASSWORD,
      NEW_APP_PASSWORD,
      ADMIN_PASSWORD,
      OTP_DIR_PASSWORD,
      RECORDER_PASSWORD,
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('bootstrapRoles and the server log (passwordcheck server)', () => {
  let server: ConfiguredServer;

  beforeAll(async () => {
    // passwordcheck refuses a password shorter than 8 characters inside ALTER ROLE.
    server = await startConfiguredServer({ shared_preload_libraries: 'passwordcheck' });
  });

  afterAll(async () => {
    await server.stop();
  });

  it('TC-R1-02-02 a refused password reaches neither the error nor the server log', async () => {
    const passwords = {
      PRB_MIGRATOR_PASSWORD: randomBytes(2).toString('hex') /* too short for passwordcheck */,
      PRB_APP_PASSWORD: APP_PASSWORD,
      PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
      PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
      PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
    };

    const failure = await bootstrapRoles(server.adminUrl, passwords).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('bootstrap_failed (SQLSTATE 22023)');
    const log = await server.logs();
    // The refusal is in the log, so the log is the right one.
    expect(log).toContain('ERROR:');
    for (const secret of Object.values(passwords)) expect(log).not.toContain(secret);
  });

  it('TC-R1-117-04 (refused) a refused password of prb_admin reaches neither the error nor the server log', async () => {
    const passwords = {
      PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
      PRB_APP_PASSWORD: APP_PASSWORD,
      PRB_ADMIN_PASSWORD: randomBytes(2).toString('hex') /* too short for passwordcheck */,
      PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
      PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
    };

    const failure = await bootstrapRoles(server.adminUrl, passwords).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('bootstrap_failed (SQLSTATE 22023)');
    // The command: exit code 1, and no password in its output.
    const io = recordIo();
    const env = { BOOTSTRAP_DATABASE_URL: server.adminUrl, ...passwords };
    expect(await runCli(['bootstrap'], env, io)).toBe(1);
    for (const secret of Object.values(passwords))
      expect(io.lines.join('\n')).not.toContain(secret);
    const log = await server.logs();
    // The refusal is in the log, so the log is the right one.
    expect(log).toContain('ERROR:');
    for (const secret of Object.values(passwords)) expect(log).not.toContain(secret);
  });

  it('TC-R1-02-02 a cancelled ALTER ROLE (statement timeout) leaves no password in the log', async () => {
    const passwords = {
      PRB_MIGRATOR_PASSWORD: testPassword('mig-hold'),
      PRB_APP_PASSWORD: testPassword('app-hold'),
      PRB_ADMIN_PASSWORD: testPassword('admin-hold'),
      PRB_OTP_DIR_PASSWORD: testPassword('otpdir-hold'),
      PRB_RECORDER_PASSWORD: testPassword('recorder-hold'),
    };
    // Each new session of the admin login: a 1 s statement timeout, and a SCRAM hash that takes
    // longer than that, so the timeout cancels ALTER ROLE ... PASSWORD (SQLSTATE 57014). The same
    // cancel comes from a wait on a concurrent ALTER ROLE or from pg_cancel_backend.
    await withUrl(server.adminUrl, async (admin) => {
      await admin.query("alter role current_user set statement_timeout = '1s'");
      await admin.query('alter role current_user set scram_iterations = 100000000');
      try {
        const failure = await bootstrapRoles(server.adminUrl, passwords).then(
          () => undefined,
          (error: unknown) => error,
        );

        expect(failure).toBeInstanceOf(Error);
        expect((failure as Error).message).toBe('bootstrap_failed (SQLSTATE 57014)');
      } finally {
        await admin.query('alter role current_user reset statement_timeout');
        await admin.query('alter role current_user reset scram_iterations');
      }
    });
    const log = await server.logs();
    expect(log).toContain('ERROR:');
    for (const secret of Object.values(passwords)) expect(log).not.toContain(secret);
  });
});
