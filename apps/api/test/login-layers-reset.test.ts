// The password reset and the 2 layers of the candidate login limit (R1-72, design §14): the reset
// clears the account subject and the 2 login text subjects of the account, and writes 1 audit row
// account.login_unlock when a delay or a lock of one of them is active. No IP address and no login
// text is in a log line of the limit, an audit value, a metric attribute or Redis.
import { createTelemetryMemory, startTelemetry } from '@prb/telemetry';
import { describe, expect, it } from 'vitest';
import {
  P1,
  P2,
  P3,
  P4,
  TELEMETRY_OFF,
  records,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import {
  IPA,
  IPB,
  IPC,
  candidateKeys,
  delay,
  expectRefused,
  expectWrong401,
  ipn,
  loginFrom,
  wrongLogin,
} from './login-lock-world.js';
import { jar, lock, loginOn, resetOn, trustOf } from './login-trust-world.js';

const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const M1 = '9876500001';
const R1 = 'WBPRB26R0000001';
const M2 = '9876500002';
const UNLOCK = 'account.login_unlock';
// P2 is a wrong password of A1 and the right password of A2. P3 is a wrong password of A2. P4 is
// the new password of A1 at the reset.

async function setUp(config: Record<string, string> = {}) {
  const w = world();
  w.configure({ ...BOT_FREE, ...config });
  const a1 = await w.seedA1();
  const a2 = await w.seedA2();
  await w.startW();
  return { w, a1, a2 };
}

// The reset of A1 with the login text from IPC. The third answer is 204.
async function resetA1(c: ApiApp, w: AccountWorld, login: string): Promise<void> {
  const answers = await resetOn(c, w, jar(), login, M1, P4, IPC);
  expect(answers[2]?.status).toBe(204);
}

// The Given of TC-R1-72-33 (a) and (b): a delay of R1 at IPA, a lock of M1, and a delay of A2 at
// IPA.
async function lockAll(c: ApiApp, w: AccountWorld): Promise<void> {
  await delay(c, w, R1, IPA);
  await lock(c, w, M1);
  w.at(0);
  for (let i = 0; i < 5; i += 1) expectWrong401(await loginFrom(c, M2, P3, IPA));
}

// The 3 logins after the reset, and the 1 unlock row.
async function expectCleared(c: ApiApp, w: AccountWorld, a1: { id: string }): Promise<void> {
  w.at(11);
  expect((await loginFrom(c, R1, P4, IPA)).status).toBe(200);
  expect((await loginFrom(c, M1, P4, IPB)).status).toBe(200);
  expect((await loginFrom(c, M2, P2, IPA)).status).toBe(429);
  const rows = await w.auditEvents(UNLOCK);
  expect(rows).toHaveLength(1);
  const [reset] = await w.auditEvents('account.password_reset');
  expect(rows[0]).toMatchObject({
    actor_role: 'anonymous',
    actor_id: null,
    object_type: 'candidate_account',
    object_id: a1.id,
    ip: '203.0.113.9',
    new_value: { by: 'password_reset' },
    request_id: reset?.request_id,
  });
}

describe('the password reset and the 2 layers of the candidate login limit', () => {
  it('TC-R1-72-33 the password reset clears the account subject and the 2 text subjects', async () => {
    const { w, a1 } = await setUp();
    const c = await w.c();
    await lockAll(c, w);
    w.at(10);
    await resetA1(c, w, M1);
    await expectCleared(c, w, a1);
  });

  it('TC-R1-72-33 (b) a reset with the registration number clears the same subjects', async () => {
    const { w, a1 } = await setUp();
    const c = await w.c();
    await lockAll(c, w);
    w.at(10);
    await resetA1(c, w, R1);
    await expectCleared(c, w, a1);
  });

  it('TC-R1-72-33 (c) a reset with no delay clears the counts and writes no unlock row', async () => {
    const { w } = await setUp();
    const c = await w.c();
    w.at(0);
    for (let i = 0; i < 2; i += 1) expectWrong401(await wrongLogin(c, R1, IPA));
    for (let i = 0; i < 2; i += 1) expectWrong401(await wrongLogin(c, M1, IPA));
    w.at(10);
    await resetA1(c, w, M1);
    w.at(11);
    // Without the clear, the 3rd wrong login of each text is its 5th try.
    for (let i = 0; i < 4; i += 1) expectWrong401(await wrongLogin(c, M1, IPA));
    expect((await loginFrom(c, M1, P4, IPA)).status).toBe(200);
    for (let i = 0; i < 4; i += 1) expectWrong401(await wrongLogin(c, R1, IPA));
    expect((await loginFrom(c, R1, P4, IPA)).status).toBe(200);
    expect(await w.auditEvents(UNLOCK)).toEqual([]);
  });

  it('TC-R1-72-33 (d) a delay of a text subject only writes the unlock row', async () => {
    const { w, a1 } = await setUp();
    const c = await w.c();
    await delay(c, w, R1, IPA);
    // The login clears the account count of the hidden subject; its pair delay at IPA stays.
    expect((await loginFrom(c, M1, P1, IPB)).status).toBe(200);
    // The test removes the hidden record: only the text subject has a delay.
    await w.redis.del(candidateKeys(w, `account:${a1.id}`, IPA).account);
    w.at(10);
    await resetA1(c, w, M1);
    expect(await w.auditEvents(UNLOCK)).toHaveLength(1);
    w.at(11);
    expect((await loginFrom(c, R1, P4, IPA)).status).toBe(200);
  });

  it('TC-R1-72-42 no IP address and no login text in a log line of the limit, an audit value, a metric or Redis', async () => {
    const { w, a1, a2 } = await setUp({ LOG_LEVEL: 'debug' });
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(TELEMETRY_OFF, {
      serviceName: 'prb-api-candidate',
      exporter: 'memory',
      memory,
    });
    try {
      const c = await w.c({ telemetry });
      // Each part starts 3000 s after the last: the counters of the earlier parts are forgotten.
      // TC-R1-72-20 (run 1).
      let base = 0;
      w.at(base);
      for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, M1, IPA));
      w.at(base + 1);
      expectWrong401(await wrongLogin(c, R1, IPA));
      w.at(base + 2);
      for (let i = 0; i < 4; i += 1) expectWrong401(await wrongLogin(c, R1, IPA));
      w.at(base + 3);
      expectRefused(await wrongLogin(c, R1, IPA), 59);

      // TC-R1-72-23 (run 1).
      base = 3000;
      await lock(c, w, M1, { at: base });
      w.at(base + 1);
      expectWrong401(await wrongLogin(c, R1, ipn(21)));
      expectWrong401(await loginFrom(c, R1, P1, ipn(22)));
      expectRefused(await loginFrom(c, M1, P1, ipn(23)), 59);
      w.at(base + 60);
      expect((await loginFrom(c, R1, P1, ipn(24))).status).toBe(200);

      // TC-R1-72-26 (a).
      base = 6000;
      w.at(base);
      for (let k = 1; k <= 30; k += 1) {
        expectWrong401(await wrongLogin(c, k % 2 === 1 ? M1 : R1, ipn(k)));
      }
      w.at(base + 1);
      expectWrong401(await loginFrom(c, R1, P1, ipn(31)));
      expectWrong401(await loginFrom(c, M1, P1, ipn(32)));
      w.at(base + 60);
      expect((await loginFrom(c, M1, P1, ipn(33))).status).toBe(200);

      // TC-R1-72-30.
      base = 9000;
      const d1 = jar();
      const d2 = jar();
      w.at(base - 600);
      expect((await loginOn(c, d1, M1, P1, IPA)).status).toBe(200);
      await lock(c, w, M1, { at: base });
      w.at(base + 1);
      expectWrong401(await loginOn(c, d2, R1, P1, IPB));
      const trusted = await loginOn(c, d1, R1, P1, IPA);
      expect(trusted.status).toBe(200);
      expect(trustOf(trusted)).toBeDefined();
      w.at(base + 2);
      expect((await loginOn(c, d2, R1, P1, IPB)).status).toBe(200);
      w.at(base + 3);
      expectRefused(await loginFrom(c, M1, P1, IPC), 57);
      w.at(base + 4);
      expect((await loginOn(c, d1, M1, P1, IPA)).status).toBe(200);

      // TC-R1-72-33 (a). After it, P4 is the password of A1.
      base = 12000;
      w.at(base);
      for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, R1, IPA));
      await lock(c, w, M1, { at: base });
      w.at(base);
      for (let i = 0; i < 5; i += 1) expectWrong401(await loginFrom(c, M2, P3, IPA));
      w.at(base + 10);
      await resetA1(c, w, M1);
      w.at(base + 11);
      expect((await loginFrom(c, R1, P4, IPA)).status).toBe(200);
      expect((await loginFrom(c, M1, P4, IPB)).status).toBe(200);
      expect((await loginFrom(c, M2, P2, IPA)).status).toBe(429);

      // TC-R1-72-40.
      base = 15000;
      w.at(base);
      for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, M1, IPA));
      w.at(base + 1);
      for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, R1, IPA));
      w.at(base + 2);
      for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, '9876500003', IPB));

      const ips = [IPA, IPB, IPC, ...Array.from({ length: 41 }, (_, i) => ipn(i + 1))];
      const texts = [M1, M2, '9876500003', R1, 'WBPRB26R0000009', a2.registrationNo];
      // The log lines of the limit.
      const events = ['login_locked', 'login_refused', 'login_lock_trusted', 'login_error'];
      const lines = records(c).filter((line) => events.includes(String(line.event)));
      for (const event of ['login_locked', 'login_refused', 'login_lock_trusted']) {
        expect(lines.filter((line) => line.event === event).length, event).toBeGreaterThan(0);
      }
      for (const line of lines) {
        expect(line).not.toHaveProperty('ip');
        const text = JSON.stringify(line);
        for (const value of [...ips, ...texts]) expect(text).not.toContain(value);
      }
      // The audit values.
      for (const row of await w.auditEvents()) {
        const text = JSON.stringify([row.old_value, row.new_value]);
        for (const value of [...ips, ...texts]) expect(text).not.toContain(value);
      }
      // The metric attributes.
      const points = (await memory.points()).filter(
        (point) => point.service === 'prb-api-candidate' && point.metric.startsWith('prb.login.'),
      );
      expect(points.length).toBeGreaterThan(0);
      for (const point of points) {
        for (const key of Object.keys(point.attributes)) {
          expect(['group', 'step', 'scope']).toContain(key);
        }
      }
      // Redis.
      const limit = (await w.dump())
        .split(/\n(?! )/)
        .filter((block) => block.startsWith('login:lim:'))
        .join('\n');
      expect(limit.length).toBeGreaterThan(0);
      for (const value of [...texts, ...ips, a1.id, a2.id, 'account:', 'decoy']) {
        expect(limit).not.toContain(value);
      }
      expect(limit).not.toMatch(/login:(?!lim:)/);
      for (const key of await w.keys('login:lim:*')) {
        expect(key).toMatch(/^login:lim:[apm]:[0-9a-f]{64}$/);
      }
    } finally {
      await telemetry.shutdown();
    }
  });
});
