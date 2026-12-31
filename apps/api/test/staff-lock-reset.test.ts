// The password reset and the staff lock (R1-116, rules 4 and 6): no step shows the lock, a locked
// account gets no new password, and after the unlock the candidate must set a new password that is
// not the old one.
import type request from 'supertest';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  P1,
  P2,
  P3,
  eventsOf,
  expectError,
  randomToken,
  sessionKeys,
  useAccountWorld,
} from './account-world.js';
import { RESET_OTP, RESET_VERIFY } from './account-flows.js';
import { recordWork, withoutQueue } from './contact-request-work.js';
import { expectWrong401, ipn, loginFrom, runtimeOf } from './login-lock-world.js';
import { jar, resetOn } from './login-trust-world.js';
import { completeReset, resetToken, rowOf, useStaffLocks } from './staff-lock-world.js';

const world = useAccountWorld();
const locks = useStaffLocks();

const A1 = '9876500001';
const A2 = '9876500002';
const REG_1 = 'WBPRB26R0000001';
const REG_2 = 'WBPRB26R0000002';
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const RUNS = 20;
const DAY = 86_400;

// An answer without the values of 1 request.
function answerOf(res: request.Response): unknown {
  const skipped = ['x-request-id', 'date', 'etag', 'set-cookie'];
  const headers = Object.entries(res.headers as Record<string, string>)
    .map(([name, value]) => [name, skipped.includes(name) ? 'any' : value])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));
  const requestId = res.headers['x-request-id'] ?? '';
  return { status: res.status, headers, text: res.text.replaceAll(requestId, 'any') };
}

describe('the password reset of an account with a staff lock', () => {
  it('TC-R1-116-28 no step shows the account or the lock', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    await w.seedA2();
    const c = await w.c();
    await locks.lock(w, a1.id);
    const steps: [string, (login: string) => Promise<request.Response>][] = [
      ['otp', (login) => c.send('post', RESET_OTP, { body: { login } })],
      [
        'verify',
        (login) =>
          c.send('post', RESET_VERIFY, {
            body: { login, dateOfBirth: '2003-08-14', code: '000000' },
          }),
      ],
      ['complete', (login) => completeReset(c, login, randomToken(), P3)],
    ];
    // The first use of each script on the connection sends its text.
    for (const [, step] of steps) await step('9876500098');
    const recorder = await recordWork(w, c);
    onTestFinished(() => {
      recorder.stop();
    });
    const expected = { otp: 202, verify: 422, complete: 422 } as Record<string, number>;
    for (const [name, step] of steps) {
      for (const [mine, other, nobody] of [
        [A1, A2, '9876500099'],
        [REG_1, REG_2, 'WBPRB26R0000099'],
      ] as const) {
        // The 2 kinds of login text have 1 recipient: the wait between 2 codes.
        w.at(name === 'otp' && mine === REG_1 ? 61 : name === 'otp' ? 0 : 62);
        const locked = await recorder.of(() => step(mine));
        const free = await recorder.of(() => step(other));
        const none = await step(nobody);
        expect(locked.res.status, name).toBe(expected[name]);
        expect(answerOf(locked.res), name).toEqual(answerOf(free.res));
        expect(answerOf(none), name).toEqual(answerOf(free.res));
        expect(withoutQueue(locked.before), name).toEqual(withoutQueue(free.before));
      }
    }
  });

  it('TC-R1-116-29 a right token sets no password during the lock, and it is used up', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    const c = await w.c();
    const row = await rowOf(w, a1.id);
    for (const [run, first] of ['lock', 'token'].entries()) {
      w.at(run * DAY);
      let token = '';
      if (first === 'token') token = await resetToken(w, A1);
      await locks.lock(w, a1.id);
      if (first === 'lock') token = await resetToken(w, A1);
      expectError(await completeReset(c, A1, token, P2), 422, 'verification_invalid');
      expect(await rowOf(w, a1.id)).toEqual(row);
      await locks.unlock(w, a1.id);
      expectError(await completeReset(c, A1, token, P2), 422, 'verification_invalid');
      expect(await rowOf(w, a1.id)).toEqual(row);
    }
    expect(await w.auditEvents('account.password_reset')).toEqual([]);
    expect(eventsOf(c, 'password_reset_completed')).toEqual([]);
    expect(await sessionKeys(w)).toEqual([]);
    expect(
      (await w.jobPayloads()).filter((job) => job.templateCode === 'account_password_changed_sms'),
    ).toEqual([]);
  });

  it('TC-R1-116-30 the reset commits before the lock or not at all, and neither password works after the unlock', async () => {
    const w = world();
    w.configure({ ...BOT_FREE, LOG_LEVEL: 'info' });
    const c = await w.c();
    const { hasher } = runtimeOf(c);
    const hash = hasher.hash.bind(hasher);
    for (let run = 0; run <= RUNS; run += 1) {
      const mobile = `98765${String(30_000 + run)}`;
      const account = await w.seedAccount({
        name: 'RIYA GHOSH',
        dateOfBirth: '2001-02-03',
        mobile,
        email: `r${mobile}@example.test`,
        password: P1,
      });
      const token = await resetToken(w, mobile);
      const before = await rowOf(w, account.id);
      let res: request.Response;
      if (run === 0) {
        // The hook: the lock commits between the check of the token and the write.
        vi.spyOn(hasher, 'hash').mockImplementationOnce(async (password) => {
          await locks.lock(w, account.id);
          return hash(password);
        });
        res = await completeReset(c, mobile, token, P2, '2001-02-03');
        expectError(res, 422, 'verification_invalid');
      } else if (run === 1) {
        // The reset commits before the lock.
        res = await completeReset(c, mobile, token, P2, '2001-02-03');
        expect(res.status, res.text).toBe(204);
        await locks.lock(w, account.id);
      } else {
        const wait = (run % 5) * 8;
        [res] = await Promise.all([
          completeReset(c, mobile, token, P2, '2001-02-03'),
          new Promise((resolve) => setTimeout(resolve, wait)).then(() => locks.lock(w, account.id)),
        ]);
      }
      const after = await rowOf(w, account.id);
      if (res.status === 204) expect(after.password_hash).not.toBe(before.password_hash);
      else {
        expectError(res, 422, 'verification_invalid');
        expect(after).toEqual(before);
      }
      await locks.unlock(w, account.id);
      for (const password of [P1, P2]) {
        expectWrong401(await loginFrom(c, mobile, password, ipn(run + 1)));
      }
    }
  });

  it('TC-R1-116-30 (unlock) a reset that started before the unlock does not set the old password again', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    const c = await w.c();
    const { hasher } = runtimeOf(c);
    const hash = hasher.hash.bind(hasher);
    // The change of the state commits between the read of the account and the write.
    const during = (change: () => Promise<void>): void => {
      vi.spyOn(hasher, 'hash').mockImplementationOnce(async (password) => {
        await change();
        return hash(password);
      });
    };
    const row = await rowOf(w, a1.id);
    // A lock and its unlock, then the unlock alone.
    during(() => locks.cycle(w, a1.id));
    const first = await completeReset(c, A1, await resetToken(w, A1), P1);
    expectError(first, 422, 'verification_invalid');
    expect(await rowOf(w, a1.id)).toEqual(row);
    w.at(100); // the next code of the same number
    await locks.lock(w, a1.id);
    during(() => locks.unlock(w, a1.id));
    const second = await completeReset(c, A1, await resetToken(w, A1), P1);
    expectError(second, 422, 'verification_invalid');
    expect(await rowOf(w, a1.id)).toEqual(row);
    expectWrong401(await loginFrom(c, A1, P1, ipn(1)));
    expect(await w.auditEvents('account.password_reset')).toEqual([]);
    w.at(200);
    expect((await completeReset(c, A1, await resetToken(w, A1), P2)).status).toBe(204);
  });

  it('TC-R1-116-32 after the unlock the candidate sets a new password that is not the old one', async () => {
    const w = world();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    await locks.cycle(w, a1.id);
    w.at(60);
    const row = await rowOf(w, a1.id);
    const token = await resetToken(w, A1);
    expectError(await completeReset(c, A1, token, P1), 422, 'password_same');
    expect(await rowOf(w, a1.id)).toEqual(row);
    w.at(200);
    const sent = w.fs.sent.length;
    const answers = await resetOn(c, w, jar(), REG_1, A1, P2, ipn(1));
    expect(answers.at(-1)?.status).toBe(204);
    await w.idle();
    expect(w.fs.sent.slice(sent).map(({ to }) => to)).toEqual([`+91${A1}`, `+91${A1}`]);
    expectWrong401(await loginFrom(c, A1, P1, ipn(2)));
    expect((await loginFrom(c, A1, P2, ipn(3))).status).toBe(200);
  });

  it('TC-R1-116-32 (b) the refusal of the old password does not use the token', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    await locks.cycle(w, a1.id);
    const token = await resetToken(w, A1);
    expectError(await completeReset(c, A1, token, P1), 422, 'password_same');
    expect((await completeReset(c, A1, token, P2)).status).toBe(204);
    // An account with no lock before: a reset to the same password is as now.
    await w.seedA2();
    expect((await completeReset(c, A2, await resetToken(w, A2), P2, '1999-01-31')).status).toBe(
      204,
    );
  });
});
