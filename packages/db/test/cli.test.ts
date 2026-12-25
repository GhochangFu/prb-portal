// Tests of the command line tool: the built file runs as a process (pnpm migrate), and runCli runs
// in the test process for the cases that need no child process.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateAllDrives, runCli } from '../src/index.js';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { recordIo } from './support/cli-io.js';
import { testFolder } from './support/folders.js';
import { failingDriveState, PROBE } from './support/probe-drives.js';
import {
  APP_PASSWORD,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  startWorld,
  type World,
} from './support/world.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const cliJs = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

let world: World;

beforeAll(async () => {
  if (!existsSync(cliJs)) {
    throw new Error(
      'Build first: pnpm --filter @prb/db build (pnpm --filter @prb/db test does it)',
    );
  }
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

// Runs `pnpm --filter @prb/db migrate ...args` with a minimal environment. It never rejects on
// exit code 1.
function run(args: string[], env: Record<string, string>): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(
      'pnpm',
      ['--filter', '@prb/db', 'migrate', ...args],
      {
        cwd: root,
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env },
        timeout: 120_000,
      },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

async function driveRowCount(): Promise<number> {
  return withAdmin(world, 'prb_central', async (client) => {
    const result = await client.query<{ n: string }>('select count(*) as n from drive_database');
    return Number(result.rows[0]?.n);
  });
}

function expectNoSecret(text: string): void {
  expect(text).not.toContain(MIGRATOR_PASSWORD);
  expect(text).not.toContain(APP_PASSWORD);
  expect(text).not.toContain(ADMIN_PASSWORD);
  expect(text).not.toContain(OTP_DIR_PASSWORD);
  expect(text).not.toContain(RECORDER_PASSWORD);
  expect(text).not.toContain('postgres://');
  expect(text).not.toContain('postgresql://');
}

describe('command line tool', () => {
  it('TC-R1-02-39 migrate with no drive ends with exit code 0', async () => {
    await world.stateC();
    expect(await driveRowCount()).toBe(0);

    const r = await run([], { MIGRATION_DATABASE_URL: world.migratorUrl });
    expect(r.code).toBe(0);
    expect(await migrateAllDrives({ url: world.migratorUrl })).toEqual({
      status: 'ok',
      drives: [],
      skipped: [],
    });

    const io = recordIo();
    expect(await runCli(['migrate'], { MIGRATION_DATABASE_URL: world.migratorUrl }, io)).toBe(0);
  });

  it('TC-R1-02-42 migrate names the failed drive and the file, and shows no secret', async () => {
    const dir = await failingDriveState(world);
    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };

    const r = await run(['--drive-migrations', dir], env);
    expect(r.code).toBe(1);
    const output = r.stdout + r.stderr;
    expect(output).toContain('drive_b');
    expect(output).toContain('9202_test_add_probe_index');
    expect(output).not.toContain(MIGRATOR_PASSWORD);
    expect(output).not.toContain('postgres://');

    const io = recordIo();
    expect(await runCli(['migrate', '--drive-migrations', dir], env, io)).toBe(1);
    const text = io.lines.join('\n');
    expect(text).toContain('drive_b');
    expect(text).toContain('9202_test_add_probe_index');
    expect(text).toContain('42P07');
    expect(text).toContain('not started: drive_c');
    expectNoSecret(text);
  });

  it('TC-R1-02-42 a failure of the last drive prints no empty not-started line', async () => {
    await world.drives('drive_a', 'drive_b');
    const dir = await testFolder('drive', PROBE);
    await withAdmin(world, driveDb('drive_b'), async (client) => {
      await client.query('set role prb_owner');
      await client.query('alter table application add column probe text');
    });

    const io = recordIo();
    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    expect(await runCli(['migrate', '--drive-migrations', dir], env, io)).toBe(1);
    expect(io.lines).toEqual([
      'central: applied 0',
      'drive drive_a: applied 1',
      '  9201_test_add_probe',
      'drive drive_b: failed at 9201_test_add_probe (migration_failed, SQLSTATE 42701): column "probe" of relation "application" already exists',
    ]);
  });

  it('TC-R1-02-42 a bad setting names the variable and a bad command or argument ends with 1', async () => {
    const secretUrl = `postgres://prb_migrator:${MIGRATOR_PASSWORD}@127.0.0.1:1/prb_central`;
    const env = { MIGRATION_DATABASE_URL: secretUrl };

    const missing = recordIo();
    expect(await runCli(['migrate'], {}, missing)).toBe(1);
    expect(missing.lines.join('\n')).toContain('MIGRATION_DATABASE_URL');

    const badUrl = recordIo();
    const badEnv = { MIGRATION_DATABASE_URL: `mysql://u:${MIGRATOR_PASSWORD}@h/d` };
    expect(await runCli(['migrate'], badEnv, badUrl)).toBe(1);
    expect(badUrl.lines.join('\n')).toContain('MIGRATION_DATABASE_URL');
    expectNoSecret(badUrl.lines.join('\n'));

    const unknown = recordIo();
    expect(await runCli(['no-such-command'], env, unknown)).toBe(1);
    expect(unknown.lines.length).toBeGreaterThan(0);
    const none = recordIo();
    expect(await runCli([], env, none)).toBe(1);

    for (const argv of [
      ['migrate', '--no-such-option'],
      ['migrate', 'extra'],
      ['migrate', '--drive-migrations'],
      ['create-drive'],
      ['create-drive', 'a', 'b'],
      ['create-drive', 'drive_a', '--port', '0'],
      ['create-drive', 'drive_a', '--port', '70000x'],
      ['create-drive', 'drive_a', '--port', '-1'],
      ['create-drive', 'drive_a', '--host', ''],
      ['create-drive', 'drive_a', '--host', 'a b'],
      ['create-drive', 'drive_a', '--central-migrations', 'x'],
    ]) {
      const io = recordIo();
      expect(await runCli(argv, env, io), argv.join(' ')).toBe(1);
      expect(io.lines.length).toBeGreaterThan(0);
      expectNoSecret(io.lines.join('\n'));
    }
    // A parseArgs error prints the usage text, not 'unexpected error'.
    const option = recordIo();
    expect(await runCli(['migrate', '--no-such-option'], env, option)).toBe(1);
    expect(option.lines.join('\n')).toContain('--no-such-option');
    expect(option.lines.join('\n')).toContain('usage: bootstrap | migrate');
    expect(option.lines.join('\n')).not.toContain('unexpected error');

    const code = recordIo();
    expect(await runCli(['create-drive', 'x; drop database prb_central'], env, code)).toBe(1);
    expect(code.lines.join('\n')).toContain('invalid_drive_code');
    expectNoSecret(code.lines.join('\n'));

    const dir = recordIo();
    expect(await runCli(['migrate', '--drive-migrations', '/no/such/dir'], env, dir)).toBe(1);
    expectNoSecret(dir.lines.join('\n'));
  });

  it('TC-R1-02-42 another TypeError prints unexpected error, not the usage text', async () => {
    await world.stateC();
    // A TypeError with a code that is not a parseArgs code, thrown by the first output line.
    const lines: string[] = [];
    const io = {
      out: () => {
        throw Object.assign(new TypeError('test: output failed'), { code: 'ERR_INVALID_ARG_TYPE' });
      },
      err: (line: string) => lines.push(line),
    };
    expect(await runCli(['migrate'], { MIGRATION_DATABASE_URL: world.migratorUrl }, io)).toBe(1);
    expect(lines).toEqual(['unexpected error: test: output failed']);
  });

  it('TC-R1-02-42 a server that is down gives exit code 1 and no password', async () => {
    const down = `postgres://prb_migrator:${MIGRATOR_PASSWORD}@127.0.0.1:1/prb_central`;
    const io = recordIo();
    expect(await runCli(['migrate'], { MIGRATION_DATABASE_URL: down }, io)).toBe(1);
    expectNoSecret(io.lines.join('\n'));
    const drive = recordIo();
    expect(await runCli(['create-drive', 'drive_a'], { MIGRATION_DATABASE_URL: down }, drive)).toBe(
      1,
    );
    expectNoSecret(drive.lines.join('\n'));
    const r = await run([], { MIGRATION_DATABASE_URL: down });
    expect(r.code).toBe(1);
    expectNoSecret(r.stdout + r.stderr);
  });

  it('TC-R1-02-42 a password and a URL inside a PostgreSQL message are replaced with ***', async () => {
    await world.drives('drive_a');
    // R1-06: the password of prb_otp_dir and the password of the URL of the recipient directory.
    const directoryPassword = `${OTP_DIR_PASSWORD}-url`;
    // R1-108: the same 2 passwords of prb_recorder.
    const recorderPassword = `${RECORDER_PASSWORD}-url`;
    const dir = await testFolder('drive', {
      '9301_test_leak': `do $$ begin raise exception 'leak ${MIGRATOR_PASSWORD} ${APP_PASSWORD} postgres://u:pw@h/d ${OTP_DIR_PASSWORD} [${directoryPassword}] ${RECORDER_PASSWORD} [${recorderPassword}]'; end $$`,
    });
    const io = recordIo();
    const env = {
      MIGRATION_DATABASE_URL: world.migratorUrl,
      PRB_APP_PASSWORD: APP_PASSWORD,
      PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
      PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
      PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      OTP_DIRECTORY_DATABASE_URL: `postgres://prb_otp_dir:${directoryPassword}@127.0.0.1:5432/prb_central`,
      RECORDER_DATABASE_URL: `postgres://prb_recorder:${recorderPassword}@127.0.0.1:5432/prb_central`,
    };
    expect(await runCli(['migrate', '--drive-migrations', dir], env, io)).toBe(1);
    const text = io.lines.join('\n');
    expect(text).toContain('9301_test_leak');
    expect(text).toContain('leak *** *** postgres://*** *** [***] *** [***]');
    expect(text).not.toContain(MIGRATOR_PASSWORD);
    expect(text).not.toContain(APP_PASSWORD);
    expect(text).not.toContain(ADMIN_PASSWORD);
    expect(text).not.toContain(OTP_DIR_PASSWORD);
    expect(text).not.toContain(RECORDER_PASSWORD);
    expect(text).not.toContain('u:pw@h');
  });

  it('TC-R1-03-31 migrate names the audit trigger problems of the failed drive, with no secret', async () => {
    await world.drives('drive_a');
    // R1-16 (review fix 6): 'user', not 'all': the system triggers of the foreign key of
    // application_draft can be turned off only by a superuser.
    const dir = await testFolder('drive', {
      '9208_test_disable': 'alter table application disable trigger user',
    });
    const io = recordIo();
    const env = { MIGRATION_DATABASE_URL: world.migratorUrl, PRB_APP_PASSWORD: APP_PASSWORD };
    expect(await runCli(['migrate', '--drive-migrations', dir], env, io)).toBe(1);
    const text = io.lines.join('\n');
    expect(text).toContain(
      'drive drive_a: failed at 9208_test_disable (audit_trigger_disabled): application: audit_delete_guard, application: audit_row, application: audit_truncate',
    );

    // A name from the catalog goes through the same redaction as a PostgreSQL message.
    const leak = await testFolder('drive', {
      '9302_test_leak_name': `create schema s; create table s."t ${MIGRATOR_PASSWORD}" (id int);`,
    });
    const leakIo = recordIo();
    expect(await runCli(['migrate', '--drive-migrations', leak], env, leakIo)).toBe(1);
    const leakText = leakIo.lines.join('\n');
    expect(leakText).toContain('(audit_trigger_disabled): s.t ***: not_in_public');
    expect(leakText).not.toContain(MIGRATOR_PASSWORD);
  });

  it('TC-R1-02-42 a URL password with a bare percent sign gives exit code 1, never a throw', async () => {
    await world.stateC();
    const odd = 'postgres://u:ab%zz@h/d';
    const good = { MIGRATION_DATABASE_URL: world.migratorUrl };

    // An unused setting with an odd password does not stop the command.
    const unused = recordIo();
    expect(await runCli(['migrate'], { ...good, BOOTSTRAP_DATABASE_URL: odd }, unused)).toBe(0);

    // A bad argument is still a message and exit code 1.
    const badArg = recordIo();
    expect(await runCli(['nope'], { BOOTSTRAP_DATABASE_URL: odd }, badArg)).toBe(1);
    expect(badArg.lines.length).toBeGreaterThan(0);

    // The odd URL is the setting of the command: exit code 1, and its password is not shown.
    const used = recordIo();
    expect(await runCli(['migrate'], { MIGRATION_DATABASE_URL: odd }, used)).toBe(1);
    expect(used.lines.join('\n')).not.toContain('ab%zz');
    const boot = recordIo();
    const env = {
      BOOTSTRAP_DATABASE_URL: odd,
      PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
      PRB_APP_PASSWORD: APP_PASSWORD,
      PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
      PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
      PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
    };
    expect(await runCli(['bootstrap'], env, boot)).toBe(1);
    expect(boot.lines.join('\n')).not.toContain('ab%zz');
  });

  it('TC-R1-02-39 create-drive makes a drive database and migrate reports it', async () => {
    await world.stateC();
    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    const io = recordIo();
    expect(
      await runCli(
        ['create-drive', 'drive_a', '--host', world.host, '--port', String(world.port)],
        env,
        io,
      ),
    ).toBe(0);
    expect(io.lines.join('\n')).toContain('drive_a');
    expectNoSecret(io.lines.join('\n'));

    const again = recordIo();
    expect(await runCli(['create-drive', 'drive_a'], env, again)).toBe(1);
    expect(again.lines.join('\n')).toContain('drive_exists');

    const migrate = recordIo();
    expect(await runCli(['migrate'], env, migrate)).toBe(0);
    expect(migrate.lines).toContain('drive drive_a: applied 0');
    expect(migrate.lines).toContain('central: applied 0');
  });

  it('TC-R1-02-39 bootstrap makes the roles from 6 settings and needs all of them', async () => {
    await world.reset();
    const env = {
      BOOTSTRAP_DATABASE_URL: world.adminUrl,
      PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
      PRB_APP_PASSWORD: APP_PASSWORD,
      PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
      PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
      PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
    };
    const io = recordIo();
    expect(await runCli(['bootstrap'], env, io)).toBe(0);
    expectNoSecret(io.lines.join('\n'));
    // The migration login works with the password that bootstrap set.
    await withLogin(
      world,
      { user: 'prb_migrator', password: MIGRATOR_PASSWORD },
      'postgres',
      async (client) => {
        expect((await client.query('select 1 as one')).rows).toHaveLength(1);
      },
    );

    for (const name of Object.keys(env) as (keyof typeof env)[]) {
      const missing = recordIo();
      const without = { ...env, [name]: '' };
      expect(await runCli(['bootstrap'], without, missing)).toBe(1);
      expect(missing.lines.join('\n')).toContain(name);
      expectNoSecret(missing.lines.join('\n'));
    }
    const badUrl = recordIo();
    const badEnv = { ...env, BOOTSTRAP_DATABASE_URL: `not a url with ${APP_PASSWORD}` };
    expect(await runCli(['bootstrap'], badEnv, badUrl)).toBe(1);
    expect(badUrl.lines.join('\n')).toContain('BOOTSTRAP_DATABASE_URL');
    expectNoSecret(badUrl.lines.join('\n'));
    expect(badUrl.lines.join('\n')).not.toContain('not a url');
  });
});
