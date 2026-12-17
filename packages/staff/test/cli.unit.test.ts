// The command line of the staff accounts (R1-07) with a fake bootstrap: the arguments, the
// settings and the redaction of each line. No database.
import { describe, expect, it } from 'vitest';
import {
  FIRST_PASSWORD_ALPHABET,
  StaffBootstrapError,
  StaffConflictError,
  newFirstPassword,
  runStaffCli,
} from '../src/index.js';
import type { StaffCliDeps } from '../src/index.js';

const USAGE = 'usage: create-super-admin --email <email> --name <name>';
const RESET_USAGE = 'usage: reset-super-admin-2fa --email <email>';
// The usage line of no command or an unknown command: the 2 commands.
const ALL_USAGE =
  'usage: create-super-admin --email <email> --name <name> | reset-super-admin-2fa --email <email>';
// URLs of servers that are never used: the fake bootstrap and the fake reset do not connect. The
// reset also reads REDIS_URL and STAFF_SESSION_HMAC_KEY (TC-R1-46-74).
const HMAC_KEY = 'unit-staff-session-hmac-key-0123456789';
const ENV = {
  MIGRATION_DATABASE_URL: 'postgres://prb_migrator:pw-unit@127.0.0.1:1/prb_central',
  REDIS_URL: 'redis://:redis-pw-unit@127.0.0.1:1',
  STAFF_SESSION_HMAC_KEY: HMAC_KEY,
};
type ResetResult = {
  id: string;
  totpReset: boolean;
  loginUnlock: boolean;
  trustRevoked: boolean;
};
const RESET_ID = '00000000-0000-4000-8000-000000000002';

interface BootstrapInput {
  email: string;
  name: string;
}

interface Run {
  code: number;
  out: string[];
  err: string[];
  calls: BootstrapInput[];
  ends: Date[]; // firstPasswordExpiresAt of each call
  resets: string[]; // the e-mail of each call of the fake 2FA reset
  logins: boolean[]; // for each call of the fake reset: a login unlock was given
  trusts: boolean[]; // for each call of the fake reset: a trust revoke with revokeAll was given
}

type Bootstrap = NonNullable<StaffCliDeps['bootstrap']>;

function fakeBootstrap(
  calls: BootstrapInput[],
  ends: Date[],
  result: () => Promise<{ id: string; firstPassword: string }> = () =>
    Promise.resolve({ id: '00000000-0000-4000-8000-000000000001', firstPassword: 'x' }),
): Bootstrap {
  return (_db, input) => {
    calls.push({ email: input.email, name: input.name });
    ends.push(input.firstPasswordExpiresAt);
    return result();
  };
}

// The clock of the command in these tests.
const NOW = new Date('2026-12-08T10:00:00.000Z');

async function run(
  args: readonly string[],
  env: NodeJS.ProcessEnv = ENV,
  result?: () => Promise<{ id: string; firstPassword: string }>,
  resetResult: ResetResult | (() => Promise<ResetResult>) = {
    id: RESET_ID,
    totpReset: true,
    loginUnlock: false,
    trustRevoked: false,
  },
): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const calls: BootstrapInput[] = [];
  const ends: Date[] = [];
  const resets: string[] = [];
  const logins: boolean[] = [];
  const trusts: boolean[] = [];
  const code = await runStaffCli(
    args,
    env,
    {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    },
    {
      bootstrap: fakeBootstrap(calls, ends, result),
      resetTotp: (_db, input) => {
        resets.push(input.email);
        logins.push(input.login !== undefined);
        trusts.push(typeof input.trust?.revokeAll === 'function');
        return typeof resetResult === 'function' ? resetResult() : Promise.resolve(resetResult);
      },
      now: () => NOW,
    },
  );
  return { code, out, err, calls, ends, resets, logins, trusts };
}

function command(email: string | undefined, name: string | undefined): string[] {
  return [
    'create-super-admin',
    ...(email === undefined ? [] : ['--email', email]),
    ...(name === undefined ? [] : ['--name', name]),
  ];
}

function expectRefused(result: Run, line: string, value?: string, usage = USAGE): void {
  expect(result.code).toBe(1);
  expect(result.out).toEqual([]);
  expect(result.err).toEqual([`${line}. ${usage}`]);
  expect(result.calls).toEqual([]);
  expect(result.resets).toEqual([]);
  if (value !== undefined && value !== '') expect(result.err.join('\n')).not.toContain(value);
}

// An e-mail of `length` characters: a local part of 64 characters and a long domain.
function emailOf(length: number): string {
  const local = 'a'.repeat(64);
  const tail = '.example.test';
  return `${local}@${'d'.repeat(length - local.length - 1 - tail.length)}${tail}`;
}

describe('runStaffCli', () => {
  it('TC-R1-07-14 bad arguments give exit code 1 and a usage line with the option name only', async () => {
    // (a) no --email.
    expectRefused(await run(command(undefined, 'RINA DAS')), 'option --email is missing');
    // (b) an e-mail that is not valid.
    expectRefused(
      await run(command('not-an-email', 'RINA DAS')),
      'option --email is not valid',
      'not-an-email',
    );
    // (c) an empty name, and no name.
    expectRefused(await run(command('sa1@prb.example.test', '')), 'option --name is not valid');
    expectRefused(
      await run(command('sa1@prb.example.test', undefined)),
      'option --name is missing',
    );

    // (d) 200 code points pass, 201 do not.
    const name200 = 'অ'.repeat(200);
    const ok200 = await run(command('sa1@prb.example.test', name200));
    expect(ok200.code).toBe(0);
    expect(ok200.calls).toEqual([{ email: 'sa1@prb.example.test', name: name200 }]);
    const name201 = 'অ'.repeat(201);
    expectRefused(
      await run(command('sa1@prb.example.test', name201)),
      'option --name is not valid',
      name201,
    );

    // (e) a password never comes from the command line.
    const withPassword = await run([
      ...command('sa1@prb.example.test', 'RINA DAS'),
      '--password',
      'Secret123',
    ]);
    expectRefused(withPassword, 'unknown option --password', 'Secret123');
    const inline = await run([
      ...command('sa1@prb.example.test', 'RINA DAS'),
      '--password=Secret123',
    ]);
    expectRefused(inline, 'unknown option --password', 'Secret123');

    // (f) the name is stored in NFC.
    for (const name of ['অনন্যা মণ্ডল', 'শোভা মণ্ডল']) {
      const nfd = name.normalize('NFD');
      const result = await run(command('sa1@prb.example.test', nfd));
      expect(result.code).toBe(0);
      expect(result.calls).toEqual([
        { email: 'sa1@prb.example.test', name: name.normalize('NFC') },
      ]);
    }
    expect('শোভা মণ্ডল'.normalize('NFD')).not.toBe('শোভা মণ্ডল'.normalize('NFC'));

    // (g) an e-mail of 254 characters passes, 255 do not.
    const email254 = emailOf(254);
    expect(email254).toHaveLength(254);
    const ok254 = await run(command(email254, 'RINA DAS'));
    expect(ok254.code).toBe(0);
    expect(ok254.calls).toEqual([{ email: email254, name: 'RINA DAS' }]);
    const email255 = emailOf(255);
    expect(email255).toHaveLength(255);
    expectRefused(
      await run(command(email255, 'RINA DAS')),
      'option --email is not valid',
      email255,
    );

    // No command, and another command.
    expectRefused(await run([]), 'unknown command', undefined, ALL_USAGE);
    expectRefused(
      await run(['drop-all', '--email', 'sa1@prb.example.test']),
      'unknown command',
      undefined,
      ALL_USAGE,
    );
  });

  it('TC-R1-07-15 the settings and each line: names only, no URL password, a new first password each run', async () => {
    // (a) no MIGRATION_DATABASE_URL.
    const noUrl = await run(command('sa1@prb.example.test', 'RINA DAS'), {});
    expect(noUrl.code).toBe(1);
    expect(noUrl.out).toEqual([]);
    expect(noUrl.err).toEqual(['Invalid or missing settings: MIGRATION_DATABASE_URL']);
    expect(noUrl.calls).toEqual([]);

    // (b) an error with the URL and its password.
    const env = { MIGRATION_DATABASE_URL: 'postgres://u:pw-XYZ@db/x' };
    const failed = await run(command('sa1@prb.example.test', 'RINA DAS'), env, () =>
      Promise.reject(new Error('connect to postgres://u:pw-XYZ@db/x failed')),
    );
    expect(failed.code).toBe(1);
    expect(failed.out).toEqual([]);
    expect(failed.err).toHaveLength(1);
    expect(failed.err[0]).toMatch(/^unexpected error: /);
    expect(failed.err[0]).toContain('***');
    expect(failed.err[0]).not.toContain('pw-XYZ');
    // The password alone, not in a URL.
    const bare = await run(command('sa1@prb.example.test', 'RINA DAS'), env, () =>
      Promise.reject(new Error('password pw-XYZ was refused')),
    );
    expect(bare.err.join('\n')).not.toContain('pw-XYZ');
    expect(bare.err.join('\n')).toContain('***');

    // The 2 known refusals: a fixed line each.
    const exists = await run(command('sa1@prb.example.test', 'RINA DAS'), ENV, () =>
      Promise.reject(new StaffBootstrapError()),
    );
    expect(exists.code).toBe(1);
    expect(exists.err).toEqual(['a super admin exists']);
    const inUse = await run(command('sa1@prb.example.test', 'RINA DAS'), ENV, () =>
      Promise.reject(new StaffConflictError('email')),
    );
    expect(inUse.code).toBe(1);
    expect(inUse.err).toEqual(['the e-mail address is in use']);

    // (c) 2 normal runs: a new first password each time, only on the output stream.
    const passwords: string[] = [];
    for (const email of ['sa1@prb.example.test', 'sa2@prb.example.test']) {
      const result = await run(command(email, 'RINA DAS'), ENV, () =>
        Promise.resolve({
          id: '00000000-0000-4000-8000-000000000001',
          firstPassword: newFirstPassword(),
        }),
      );
      expect(result.code).toBe(0);
      expect(result.err).toEqual([]);
      expect(result.out).toHaveLength(3);
      expect(result.out[0]).toBe(`super admin ${email}: created`);
      expect(result.out[2]).toBe('the first password expires at 2026-12-11T10:00:00.000Z');
      const match = /^first password: (.{20})$/.exec(result.out[1] ?? '');
      const password = match?.[1] ?? '';
      expect(password).toHaveLength(20);
      for (const char of password) expect(FIRST_PASSWORD_ALPHABET).toContain(char);
      passwords.push(password);
    }
    expect(passwords[0]).not.toBe(passwords[1]);
  });

  it('TC-R1-07-11 (first password) the first password expires after STAFF_FIRST_PASSWORD_TTL_SECONDS', async () => {
    const byDefault = await run(command('sa1@prb.example.test', 'RINA DAS'));
    expect(byDefault.code).toBe(0);
    expect(byDefault.calls).toEqual([{ email: 'sa1@prb.example.test', name: 'RINA DAS' }]);
    expect(byDefault.ends).toEqual([new Date(NOW.getTime() + 259_200_000)]);
    const set = await run(command('sa1@prb.example.test', 'RINA DAS'), {
      ...ENV,
      STAFF_FIRST_PASSWORD_TTL_SECONDS: '3600',
    });
    expect(set.code).toBe(0);
    expect(set.ends).toEqual([new Date(NOW.getTime() + 3_600_000)]);
    expect(set.out[2]).toBe('the first password expires at 2026-12-08T11:00:00.000Z');
    const bad = await run(command('sa1@prb.example.test', 'RINA DAS'), {
      ...ENV,
      STAFF_FIRST_PASSWORD_TTL_SECONDS: '60',
    });
    expect(bad.code).toBe(1);
    expect(bad.out).toEqual([]);
    expect(bad.err).toEqual(['Invalid or missing settings: STAFF_FIRST_PASSWORD_TTL_SECONDS']);
    expect(bad.calls).toEqual([]);
  });

  it('TC-R1-07-14 [reset-super-admin-2fa] bad arguments give exit code 1 and the usage line of the command', async () => {
    const reset = (...args: string[]) => run(['reset-super-admin-2fa', ...args]);
    expectRefused(await reset(), 'option --email is missing', undefined, RESET_USAGE);
    expectRefused(
      await reset('--email', 'not-an-email'),
      'option --email is not valid',
      'not-an-email',
      RESET_USAGE,
    );
    // No other option: no --name, and no password from the command line.
    expectRefused(
      await reset('--email', 'sa1@prb.example.test', '--name', 'RINA DAS'),
      'unknown option --name',
      'RINA DAS',
      RESET_USAGE,
    );
    expectRefused(
      await reset('--email', 'sa1@prb.example.test', '--password=Secret123'),
      'unknown option --password',
      'Secret123',
      RESET_USAGE,
    );
    // The e-mail is in the normal form, and the line has the masked e-mail only.
    const ok = await reset('--email', 'SA1@prb.example.test');
    expect(ok.code).toBe(0);
    expect(ok.resets).toEqual(['sa1@prb.example.test']);
    expect(ok.out).toEqual([
      '{"event":"staff_totp_reset_cli","account":"00000000-0000-4000-8000-000000000002","email":"sa***@prb.example.test"}',
    ]);
    // A create-super-admin option is not an option of this command.
    expect(ok.calls).toEqual([]);
  });

  it('TC-R1-46-74 [reset-super-admin-2fa] the command reads REDIS_URL and STAFF_SESSION_HMAC_KEY first and writes 1 line for each change', async () => {
    const reset = ['reset-super-admin-2fa', '--email', 'SA1@prb.example.test'];
    // (a) A missing or bad setting: exit 1, the names only, and no reset.
    for (const [env, names] of [
      [{ ...ENV, REDIS_URL: undefined }, 'REDIS_URL'],
      [{ ...ENV, REDIS_URL: 'http://127.0.0.1:1' }, 'REDIS_URL'],
      [{ ...ENV, STAFF_SESSION_HMAC_KEY: undefined }, 'STAFF_SESSION_HMAC_KEY'],
      [{ ...ENV, STAFF_SESSION_HMAC_KEY: 'short' }, 'STAFF_SESSION_HMAC_KEY'],
      [{ ...ENV, STAFF_LOGIN_FAILURE_WINDOW_SECONDS: '59' }, 'STAFF_LOGIN_FAILURE_WINDOW_SECONDS'],
    ] as const) {
      const refused = await run(reset, env);
      expect(refused.code).toBe(1);
      expect(refused.out).toEqual([]);
      expect(refused.err).toEqual([`Invalid or missing settings: ${names}`]);
      expect(refused.resets).toEqual([]);
    }
    // (b) The reset gets the login unlock. The 2FA and the login limit: 2 lines.
    const both = await run(reset, ENV, undefined, {
      id: RESET_ID,
      totpReset: true,
      loginUnlock: true,
      trustRevoked: false,
    });
    expect(both.code).toBe(0);
    expect(both.logins).toEqual([true]);
    expect(both.out).toEqual([
      `{"event":"staff_totp_reset_cli","account":"${RESET_ID}","email":"sa***@prb.example.test"}`,
      `{"event":"staff_login_unlock_cli","account":"${RESET_ID}","email":"sa***@prb.example.test"}`,
    ]);
    // (c) Only the login limit (no 2FA): 1 line.
    const unlockOnly = await run(reset, ENV, undefined, {
      id: RESET_ID,
      totpReset: false,
      loginUnlock: true,
      trustRevoked: false,
    });
    expect(unlockOnly.out).toEqual([
      `{"event":"staff_login_unlock_cli","account":"${RESET_ID}","email":"sa***@prb.example.test"}`,
    ]);
    // (d) An error of Redis: the line has no URL, no password and no HMAC key.
    const failed = await run(reset, ENV, undefined, () =>
      Promise.reject(
        new Error(`connect ECONNREFUSED redis://:redis-pw-unit@127.0.0.1:1 key ${HMAC_KEY}`),
      ),
    );
    expect(failed.code).toBe(1);
    expect(failed.err).toEqual(['unexpected error: connect ECONNREFUSED redis://*** key ***']);
    // (e) No line has the Redis URL, its password or the HMAC key.
    for (const line of [...both.out, ...unlockOnly.out]) {
      for (const secret of ['redis-pw-unit', HMAC_KEY, '127.0.0.1']) {
        expect(line).not.toContain(secret);
      }
    }
  });
  it('TC-R1-70-47 [reset-super-admin-2fa] the command gives a trust revoke to the reset and writes its line', async () => {
    const reset = ['reset-super-admin-2fa', '--email', 'SA1@prb.example.test'];
    const revoked = await run(reset, ENV, undefined, {
      id: RESET_ID,
      totpReset: true,
      loginUnlock: false,
      trustRevoked: true,
    });
    expect(revoked.code).toBe(0);
    expect(revoked.trusts).toEqual([true]);
    expect(revoked.out).toEqual([
      `{"event":"staff_totp_reset_cli","account":"${RESET_ID}","email":"sa***@prb.example.test"}`,
      `{"event":"staff_login_trust_revoked_cli","account":"${RESET_ID}","email":"sa***@prb.example.test"}`,
    ]);
    // No revocation: no line.
    const none = await run(reset, ENV, undefined, {
      id: RESET_ID,
      totpReset: false,
      loginUnlock: true,
      trustRevoked: false,
    });
    expect(none.trusts).toEqual([true]);
    expect(none.out.join('\n')).not.toContain('staff_login_trust_revoked_cli');
    // A bad STAFF_LOGIN_TRUST_SECONDS: exit 1, the name only, and no reset.
    const bad = await run(reset, { ...ENV, STAFF_LOGIN_TRUST_SECONDS: '30d' });
    expect(bad.code).toBe(1);
    expect(bad.out).toEqual([]);
    expect(bad.err).toEqual(['Invalid or missing settings: STAFF_LOGIN_TRUST_SECONDS']);
    expect(bad.resets).toEqual([]);
  });
});
