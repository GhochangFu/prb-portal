// The audit acceptance test of the commands of an operator (R1-36). Each command runs as a process
// of its own from `dist`, as on the server, with the logins and the settings of the test world.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  ADMIN_PASSWORD,
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  type AuditWorld,
} from '@prb/test-world';
import { notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { usePublishWorld } from './publish-world.js';

const world = usePublishWorld();
const log = useAcceptance('commands', () => world().pg);

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const REASON = 'Order 12/2026';
const EMAIL = 'first.admin@prb.example.test';

interface Result {
  code: number;
  output: string;
}

function run(packageName: string, args: string[], env: Record<string, string>): Promise<Result> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [`${REPO}packages/${packageName}/dist/cli.js`, ...args],
      { cwd: REPO, env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test', ...env } },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
        resolve({ code, output: `${stdout}${stderr}` });
      },
    );
  });
}

// Runs the command of the name in the catalog, for example `db migrate`.
async function command(
  name: string,
  args: string[],
  env: Record<string, string>,
  exit = 0,
): Promise<string> {
  const [packageName = '', ...words] = name.split(' ');
  let text = '';
  await log.process(`command ${name}`, async () => {
    const { code, output } = await run(packageName, [...words, ...args], env);
    text = output;
    expect(code, `${name}: ${output}`).toBe(exit);
  });
  return text;
}

describe('the commands in the audit log', () => {
  it('TC-R1-36-12 (a) the commands of the databases', async () => {
    const { pg } = world();
    const migrator = { MIGRATION_DATABASE_URL: pg.migratorUrl };
    // The world has rows of drives with no database: `migrate` would stop at them.
    await takeUnreadyDrives(pg);
    await command('db bootstrap', [], {
      BOOTSTRAP_DATABASE_URL: pg.adminUrl,
      PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
      PRB_APP_PASSWORD: APP_PASSWORD,
      PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
      PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
      PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
    });
    await command('db migrate', [], migrator);
    await command('db create-drive', ['r1_36_drive'], migrator);
  });

  it('TC-R1-36-12 (b) the commands of the drive files and of the master data', async () => {
    const { pg } = world();
    const migrator = { MIGRATION_DATABASE_URL: pg.migratorUrl };
    const file = 'drives/wbp_cons_2024/v1.json';
    await command('drive-config check', [file], {});
    await command('drive-config open-points', [], {});
    // The version again: the world took it away.
    await takeVersion(pg);
    const actor = ['--actor', 'staff-0001', '--reason', REASON];
    await command('drive-config record', [file, ...actor], migrator);
    const masters = 'packages/profile/test/fixtures/masters-test.json';
    await command('profile masters load', ['--file', masters, '--reason', REASON], migrator);
  });

  it('TC-R1-36-12 (c) the commands of the first super admin', async () => {
    const w = world();
    // The first super admin: no staff account exists.
    await w.pg.guardOff('prb_central', (client) =>
      client.query('delete from public.staff_account'),
    );
    const env = {
      MIGRATION_DATABASE_URL: w.pg.migratorUrl,
      REDIS_URL: `redis://${String(w.redis.options.host)}:${String(w.redis.options.port)}`,
      STAFF_SESSION_HMAC_KEY: randomBytes(32).toString('base64'),
    };
    await command('staff create-super-admin', ['--email', EMAIL, '--name', 'ASHA ROY'], env);
    // The account has a second factor, as after its enrolment.
    await w.pg.guardOff('prb_central', (client) =>
      client.query(
        "update public.staff_account set totp_secret_enc = 'x', totp_enabled_at = now() where email = $1",
        [EMAIL],
      ),
    );
    await command('staff reset-super-admin-2fa', ['--email', EMAIL], env);
  });

  it('TC-R1-36-12 (d) the test messages: the event comes before the try', async () => {
    // No server listens on this port: the send fails, and the event of the try is in the log.
    const env = {
      ...notifyTestEnv(),
      CENTRAL_DATABASE_URL: world().pg.appUrl,
      EMAIL_ADAPTER: 'smtp',
      SMTP_URL: 'smtp://127.0.0.1:9',
      SMS_ADAPTER: 'relay',
      SMS_RELAY_URL: 'https://127.0.0.1:9',
    };
    const reason = ['--reason', REASON];
    const email = ['--to', 'operator@prb.example.test', ...reason];
    await command('notify send-test-email', email, env, 1);
    await command('notify send-test-sms', ['--to', '9876543210', ...reason], env, 1);
    // Exit code 1: 3 templates are not registered yet (R1-110).
    const output = await command('notify check-sms-templates', [], {}, 1);
    expect(output).toContain('"code":"otp_registration_sms"');
  });

  it('TC-R1-36-12 (e) each command is proved', () => {
    log.expectAreaProved();
  });
});

// The 2 resets run as the superuser with no trigger: they are not a change of the portal.
function takeUnreadyDrives(pg: AuditWorld): Promise<unknown> {
  return pg.guardOff('prb_central', (client) =>
    client.query(
      "with version as (delete from public.drive_config_version where drive_code like 't\\_%') delete from public.drive_database where drive_code like 't\\_%'",
    ),
  );
}

function takeVersion(pg: AuditWorld): Promise<unknown> {
  return pg.guardOff('prb_central', (client) =>
    client.query(
      "with test_set as (delete from public.drive_config_test_set where drive_code = 'wbp_cons_2024') delete from public.drive_config_version where drive_code = 'wbp_cons_2024'",
    ),
  );
}
