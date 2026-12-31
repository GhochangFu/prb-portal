// No secret in the outputs of the login limit (R1-46, design §16 "No secret in ... tables", brief D6
// and D7, legacy problem 7): the audit values, the log lines of the limit, the metric attributes and
// the Redis dump of a candidate run and of a staff run.
import { createTelemetryMemory, startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  P1,
  P2,
  P3,
  TELEMETRY_OFF,
  expectError,
  records,
  useAccountWorld,
  type Row,
} from './account-world.js';
import { RESET_COMPLETE } from './account-flows.js';
import { IPA, IPB, IPC, ipn, loginFrom, wrongLogin } from './login-lock-world.js';
import { step1Of } from './login-lock-staff-world.js';
import { KEYRE, expectNoClear } from './otp-ip-keys-world.js';
import { RQ } from './staff-reset-world.js';
import { Q1, Q2, STAFF, useStaffWorld } from './staff-world.js';

const accounts = useAccountWorld();
const staff = useStaffWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };

const CANDIDATE_EVENTS = ['login_locked', 'login_refused'];
const STAFF_EVENTS = ['staff_login_locked', 'staff_login_refused', 'staff_login_unlock'];
const ATTRIBUTE_KEYS = ['group', 'step', 'scope'];
const ATTRIBUTE_VALUES = [
  'candidate',
  'staff',
  'password',
  'second_factor',
  'account',
  'account_ip',
];
// m: the audit mark of a subject and a scope (TC-R1-46-73).
const KEY_PATTERN = /^(login|staff):lim:[apum]:[0-9a-f]{64}$/;

// The audit values of the rows. audit_event: old_value and new_value, checked for each forbidden
// value. audit_change: old_row and new_row are the full rows of the table (design §14: the seed and
// the password reset write the account row, with its login text). This item writes no
// audit_change row, so those rows are checked only for the IP addresses and the passwords.
function expectPlainRows(
  events: Row[],
  changes: Row[],
  forbiddenOf: (action: unknown) => string[],
  secrets: string[],
): void {
  for (const row of events) {
    const text = JSON.stringify([row.old_value, row.new_value]);
    for (const value of forbiddenOf(row.action)) expect(text).not.toContain(value);
  }
  for (const row of changes) {
    const text = JSON.stringify([row.old_value, row.new_value, row.old_row, row.new_row]);
    for (const value of secrets) expect(text).not.toContain(value);
  }
}

// Each attribute of each data point prb.login.* has an allowed key and an allowed value.
async function expectPlainMetrics(memory: TelemetryMemory, service: string): Promise<void> {
  const points = (await memory.points()).filter(
    (point) => point.service === service && point.metric.startsWith('prb.login.'),
  );
  expect(points.length).toBeGreaterThan(0);
  for (const point of points) {
    for (const [key, value] of Object.entries(point.attributes)) {
      expect(ATTRIBUTE_KEYS).toContain(key);
      expect(ATTRIBUTE_VALUES).toContain(value);
    }
  }
}

// The log lines of the limit: no ip field and no full value; each event is there.
function expectPlainLines(
  lines: Record<string, unknown>[],
  events: string[],
  forbidden: string[],
): void {
  const limit = lines.filter((line) => events.includes(String(line.event)));
  for (const event of events) {
    expect(limit.filter((line) => line.event === event).length).toBeGreaterThan(0);
  }
  for (const line of limit) {
    expect(line).not.toHaveProperty('ip');
    const text = JSON.stringify(line);
    for (const value of forbidden) expect(text).not.toContain(value);
  }
}

// The Redis dump has no entry of the list, and each key of the limit is a keyed hash. The keys
// otp:ip:* of the OTP limit have the keyed hash of the IP address (R1-71): they are in the check.
function expectPlainRedis(dump: string, keys: string[], forbidden: string[]): void {
  const blocks = dump.split(/\n(?! )/);
  expect(blocks.length).toBeGreaterThan(0);
  const otpBlocks = blocks.filter((block) => block.startsWith('otp:ip:'));
  expect(otpBlocks.length).toBeGreaterThan(0);
  for (const block of otpBlocks) {
    expect(block.split('\n')[0]?.split(' ')[0]).toMatch(KEYRE);
    expectNoClear(block);
  }
  const text = blocks.join('\n');
  for (const value of forbidden) expect(text).not.toContain(value);
  expect(keys.length).toBeGreaterThan(0);
  for (const key of keys) expect(key).toMatch(KEY_PATTERN);
}

describe('no secret in the outputs of the login limit', () => {
  it('TC-R1-46-32 (candidate) no audit value, log line, metric attribute or Redis value of the login limit has a secret', async () => {
    const w = accounts();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    const a2 = await w.seedA2();
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(TELEMETRY_OFF, {
      serviceName: 'prb-api-candidate',
      exporter: 'memory',
      memory,
    });
    try {
      const c = await w.c({ telemetry });
      // TC-R1-46-21: the delays 60 and 120 of A1 and IPA, and a refused login.
      for (const seconds of [0, 1, 2, 3, 4, 64]) {
        w.at(seconds);
        expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
      }
      expect((await loginFrom(c, '9876500001', P1, IPA)).status).toBe(429);
      // A wrong login with the registration number from IPB.
      expectError(await wrongLogin(c, a1.registrationNo, IPB), 401, 'unauthorized');
      // TC-R1-46-22 (a): the account lock of A2 (P3 is a wrong password of A2).
      for (let n = 1; n <= 20; n += 1) await loginFrom(c, '9876500002', P3, ipn(n));
      expect((await loginFrom(c, '9876500002', P2, IPB)).status).toBe(429);
      // TC-R1-46-25: the unknown logins.
      for (let i = 0; i < 5; i += 1) await wrongLogin(c, '9876500003', IPA);
      for (let n = 21; n <= 40; n += 1) await wrongLogin(c, '9876500004', ipn(n));
      expect((await loginFrom(c, '9876500003', P2, IPA)).status).toBe(429);
      // R1-71: an OTP request of the password reset from IPA (an otp:ip: key of IPA).
      expect(
        (
          await c.send('post', '/candidate/v1/password-reset/otp', {
            body: { login: '9876500002' },
            ip: IPA,
          })
        ).status,
      ).toBe(202);
      // TC-R1-46-30 (a): the password reset of A1 clears the lock.
      w.at(70);
      const token = await w.tok('password_reset', 'sms', '9876500001', { direct: true });
      const reset = await c.send('post', RESET_COMPLETE, {
        body: {
          login: '9876500001',
          dateOfBirth: '2003-08-14',
          verificationToken: token,
          newPassword: P3,
        },
        ip: IPC,
      });
      expect(reset.status).toBe(204);
      expect(await w.auditEvents('account.login_unlock')).toHaveLength(1);

      const ips = [IPA, IPB, IPC, ...Array.from({ length: 40 }, (_, i) => ipn(i + 1))];
      const full = [
        '9876500001',
        '9876500002',
        '9876500003',
        '9876500004',
        a1.registrationNo,
        a2.registrationNo,
        'WBPRB26R0000001',
        P1,
        P2,
        P3,
        '$argon2id$',
      ];
      // Rows: no IP address, no login text (full or masked), no password.
      expectPlainRows(
        await w.auditEvents(),
        await w.auditChanges(),
        () => [...ips, ...full, '98******01'],
        [...ips, P1, P2, P3, '$argon2id$'],
      );
      expectPlainLines(records(c), CANDIDATE_EVENTS, [...ips, ...full]);
      await expectPlainMetrics(memory, 'prb-api-candidate');
      // R1-72: no subject text (login:<text>, account:<id>, decoy:<text>) in a key or a value of
      // the login limit.
      const dump = await w.dump();
      const limitBlocks = dump.split(/\n(?! )/).filter((block) => block.startsWith('login:lim:'));
      expect(limitBlocks.length).toBeGreaterThan(0);
      expect(limitBlocks.join('\n')).not.toMatch(/login:(?!lim:)/);
      expectPlainRedis(dump, await w.keys('login:lim:*'), [
        ...ips,
        ...full,
        '98******01',
        a1.id,
        a2.id,
        'decoy',
        'account:',
      ]);
    } finally {
      await telemetry.shutdown();
    }
  });

  it('TC-R1-46-32 (staff) no audit value, log line, metric attribute or Redis value of the login limit has a secret', async () => {
    const w = staff();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(
      { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
      { serviceName: 'prb-api-admin', exporter: 'memory', memory },
    );
    try {
      const m = await w.m({ telemetry });
      const cookie = await w.login(m, sa1, { ip: IPC });
      // TC-R1-46-40: the delays 60 and 120 of PU1 and IPA, a refused step 1, and the unknown e-mail.
      for (const second of [0, 1, 2, 3, 4, 64]) {
        w.at(second);
        expectError(await step1Of(m, pu1.account.email, Q2, IPA), 401, 'unauthorized');
      }
      w.at(65);
      expectError(await step1Of(m, pu1.account.email, Q1, IPA), 429, 'too_many_requests');
      w.at(100);
      for (let n = 0; n < 5; n += 1) {
        expectError(await step1Of(m, 'nobody@prb.example.test', Q2, IPB), 401, 'unauthorized');
      }
      // TC-R1-46-45: the unlock by the super admin.
      const unlocked = await m.send('post', `${STAFF}/${pu1.account.id}/login-unlock`, {
        body: { reason: 'Ticket 5521, user called' },
        cookie,
        ip: IPC,
      });
      expect(unlocked.status).toBe(204);

      // R1-71: an OTP request of the staff password reset from IPB (an otp:ip: key of IPB).
      expect((await RQ(m, 'nobody@prb.example.test', { ip: IPB })).status).toBe(202);
      const ips = [IPA, IPB, IPC];
      const emails = [sa1.account.email, pu1.account.email, 'nobody@prb.example.test'];
      const full = [...ips, ...emails, Q1, Q2, '$argon2id$'];
      const masked = ['sa***@prb.example.test', 'no***@prb.example.test'];
      // Rows: the R1-07 rows staff.login_failed keep their masked e-mail ({ emailMasked }).
      expectPlainRows(
        await w.auditEvents(),
        await w.auditChanges(),
        (action) => (action === 'staff.login_failed' ? full : [...full, ...masked]),
        [...ips, Q1, Q2, '$argon2id$'],
      );
      expectPlainLines(
        m.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>),
        STAFF_EVENTS,
        full,
      );
      await expectPlainMetrics(memory, 'prb-api-admin');
      expectPlainRedis(await w.dump(), await w.keys('staff:lim:*'), [...full, ...masked]);
      // No account ID in a key or a value of the limit.
      for (const key of await w.keys('staff:lim:*')) {
        // An audit mark (staff:lim:m:) is a text with the end of its window (TC-R1-46-73).
        const value = key.startsWith('staff:lim:m:')
          ? String(await w.redis.get(key))
          : JSON.stringify(await w.redis.hgetall(key));
        for (const id of [sa1.account.id, pu1.account.id]) {
          expect(key).not.toContain(id);
          expect(value).not.toContain(id);
        }
      }
    } finally {
      await telemetry.shutdown();
    }
  });

  it('TC-R1-71-24 the Redis check of the login limit has no exclusion of otp:ip:', () => {
    const text = readFileSync(new URL(import.meta.url), 'utf8');
    const exclusion = ['filter((block) => !block', '.startsWith('].join('');
    expect(text).not.toContain(exclusion);
  });
});
