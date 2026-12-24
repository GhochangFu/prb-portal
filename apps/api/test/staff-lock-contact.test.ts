// The contact values of an account with a staff lock (R1-116, rules 4 and 5): the candidate cannot
// refuse a request of the staff and cannot change an own value, and the request of the staff works as
// for each other account, with the 2 codes and with no session.
import type { CandidateAccount } from '@prb/accounts';
import type request from 'supertest';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  P4 as NEW_PASSWORD,
  expectError,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import {
  CONTACT_CHANGE,
  PASSWORD,
  REG_START,
  RESET_OTP,
  contactToken,
  sendOf,
} from './account-flows.js';
import {
  CANDIDATE_PASSWORD,
  CONTACT_REQUESTS,
  DAY_SECONDS,
  atSeconds,
  codeOf,
  create,
  createBody,
  useContactAdminWorld,
} from './contact-request-admin-world.js';
import {
  A1,
  E1,
  LIFE,
  N1,
  PERSON_1,
  PERSON_2,
  contactOf,
  expectInvalid,
  expectNoNewCodes,
  openFor,
  postCodes,
  postComplete,
  requestState,
  sendCodes,
  type Person,
} from './contact-request-world.js';
import { recordWork, withoutQueue } from './contact-request-work.js';
import { expectWrong401, ipn, loginFrom, runtimeOf } from './login-lock-world.js';
import {
  STAFF_LOCKED,
  completeReset,
  forcedSession,
  resetToken,
  rowOf,
  useStaffLocks,
} from './staff-lock-world.js';

const world = useContactAdminWorld();
const locks = useStaffLocks();

const REFUSE = '/candidate/v1/account/contact-request/refuse';
const RUNS = 20;
const PERSON_3: Person = { registrationNo: 'WBPRB26R0000003', dateOfBirth: '1998-05-02' };

const refuse = (c: ApiApp, cookie: string): Promise<request.Response> =>
  c.send('post', REFUSE, { cookie });

// The lock after a short wait that is different for each run.
const lockSoon = async (w: AccountWorld, id: string, run: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, run % 5));
  await locks.lock(w, id);
};

// Runs hook 1 time, before the next transaction of the app: after the checks of the request.
function beforeWrite(c: ApiApp, hook: () => Promise<void>): void {
  const { db } = runtimeOf(c);
  const transaction = db.transaction.bind(db);
  vi.spyOn(db, 'transaction').mockImplementationOnce(() => {
    const builder = transaction();
    const execute = builder.execute.bind(builder);
    vi.spyOn(builder, 'execute').mockImplementation(async (callback) => {
      await hook();
      return execute(callback);
    });
    return builder;
  });
}

function newAccount(w: AccountWorld, run: number): Promise<CandidateAccount> {
  const mobile = `98765${String(40_000 + run)}`;
  return w.seedAccount({
    name: 'RIYA GHOSH',
    dateOfBirth: '2001-02-03',
    mobile,
    email: `r${mobile}@example.test`,
    password: CANDIDATE_PASSWORD,
  });
}

describe('the candidate with a locked account changes no contact value', () => {
  it('TC-R1-116-34 no refuse commits after the lock', async () => {
    const w = world();
    const c = await w.c();
    for (let run = 0; run <= RUNS; run += 1) {
      const account = await newAccount(w, run);
      const opened = await openFor(w, account, 'both', {
        newMobile: `98766${String(40_000 + run)}`,
        newEmail: `n${String(run)}@example.test`,
      });
      const cookie = await forcedSession(c, account.id);
      const before = (await w.auditEvents('contact_request.refuse')).length;
      let res: request.Response;
      if (run === 0) {
        beforeWrite(c, () => locks.lock(w, account.id));
        res = await refuse(c, cookie);
        expectError(res, 401, 'unauthorized');
      } else {
        [res] = await Promise.all([refuse(c, cookie), lockSoon(w, account.id, run)]);
      }
      const { state } = await requestState(w, opened.id);
      const events = (await w.auditEvents('contact_request.refuse')).length - before;
      if (res.status === 204) expect([state, events]).toEqual(['refused', 1]);
      else {
        expectError(res, 401, 'unauthorized');
        expect([state, events]).toEqual(['waiting', 0]);
      }
      expectError(await refuse(c, await forcedSession(c, account.id)), 401, 'unauthorized');
      expect((await requestState(w, opened.id)).state).toBe(state);
    }
  });

  it('TC-R1-116-35 (a) no own change of the mobile number commits after the lock', async () => {
    const w = world();
    await w.startW();
    const c = await w.c();
    const o = sendOf(c);
    for (let run = 0; run <= RUNS; run += 1) {
      atSeconds(w, run * 3600);
      const account = await newAccount(w, run);
      const cookie = await forcedSession(c, account.id);
      const newValue = `98767${String(40_000 + run)}`;
      const oldToken = await contactToken(w, o, cookie, {
        channel: 'sms',
        target: 'old',
        newValue,
        to: account.mobile,
      });
      const newToken = await contactToken(w, o, cookie, {
        channel: 'sms',
        target: 'new',
        newValue,
        to: newValue,
        oldToken,
      });
      const change = (): Promise<request.Response> =>
        c.send('post', CONTACT_CHANGE, {
          cookie,
          body: { channel: 'sms', newValue, oldToken, newToken },
        });
      const before = await rowOf(w, account.id);
      let res: request.Response;
      if (run === 0) {
        beforeWrite(c, () => locks.lock(w, account.id));
        res = await change();
        expectError(res, 422, 'verification_invalid');
      } else {
        [res] = await Promise.all([change(), lockSoon(w, account.id, run)]);
      }
      const after = await rowOf(w, account.id);
      if (res.status < 300) expect(after.mobile).toBe(newValue);
      else {
        expect([401, 422]).toContain(res.status);
        expect(after).toEqual(before);
      }
    }
  });

  it('TC-R1-116-35 (b) no own change of the password commits after the lock', async () => {
    const w = world();
    const c = await w.c();
    for (let run = 0; run <= RUNS; run += 1) {
      const account = await newAccount(w, run);
      const cookie = await forcedSession(c, account.id);
      const change = (): Promise<request.Response> =>
        c.send('put', PASSWORD, {
          cookie,
          ip: ipn(run + 1),
          body: { currentPassword: CANDIDATE_PASSWORD, newPassword: NEW_PASSWORD },
        });
      const before = await rowOf(w, account.id);
      let res: request.Response;
      if (run === 0) {
        beforeWrite(c, () => locks.lock(w, account.id));
        res = await change();
        expect(res.status).toBe(422);
      } else {
        const wait = (run % 5) * 15;
        [res] = await Promise.all([
          change(),
          new Promise((resolve) => setTimeout(resolve, wait)).then(() => locks.lock(w, account.id)),
        ]);
      }
      const after = await rowOf(w, account.id);
      if (res.status < 300) expect(after.password_hash).not.toBe(before.password_hash);
      else {
        expect([401, 422]).toContain(res.status);
        expect(after).toEqual(before);
      }
      await locks.unlock(w, account.id);
      for (const password of [CANDIDATE_PASSWORD, NEW_PASSWORD]) {
        expectWrong401(await loginFrom(c, account.mobile, password, ipn(100 + run)));
      }
    }
  });
});

describe('the change of the password and an unlock', () => {
  it('TC-R1-116-35 (c) a change that started before a lock does not commit after its unlock', async () => {
    const w = world();
    const c = await w.c();
    const account = await newAccount(w, 0);
    const cookie = await forcedSession(c, account.id);
    const before = await rowOf(w, account.id);
    beforeWrite(c, () => locks.cycle(w, account.id));
    const res = await c.send('put', PASSWORD, {
      cookie,
      body: { currentPassword: CANDIDATE_PASSWORD, newPassword: NEW_PASSWORD },
    });
    expectError(res, 422, 'current_password_wrong');
    expect(await rowOf(w, account.id)).toEqual(before);
    expect(await w.auditEvents('account.password_change')).toEqual([]);
    expectWrong401(await loginFrom(c, account.mobile, NEW_PASSWORD, ipn(1)));
  });
});

describe('the contact change request of the staff for a locked account', () => {
  it.each(['mobile', 'email', 'both'] as const)(
    'TC-R1-116-36 a request for %s is opened and completed with the 2 codes during the lock',
    async (lost) => {
      const w = world();
      const a1 = await w.candidate('A1');
      const m = await w.admin();
      const pa1 = await w.signedIn(m, 'PA1');
      const c = await w.c();
      await locks.lock(w, a1.id);
      const locked = await w.accountRow(a1.id);
      const made = await create(m, pa1.cookie, createBody(a1.id, lost));
      expect(made.status, made.text).toBe(201);
      // TC-R1-116-37: the warnings go to the 2 old values at once, also during the lock.
      const warned = (await w.jobPayloads()).filter((job) =>
        job.templateCode.startsWith('contact_request_warning_'),
      );
      expect(warned.map(({ recipient }) => recipient).sort()).toEqual([A1.mobile, A1.email].sort());
      atSeconds(w, lost === 'both' ? DAY_SECONDS : 60);
      const pair = await sendCodes(w, c, PERSON_1);
      const done = await postComplete(c, PERSON_1, pair);
      expect(done.status, done.text).toBe(204);
      expect(await contactOf(w, a1.id)).toMatchObject({
        mobile: lost === 'email' ? A1.mobile : N1,
        email: lost === 'mobile' ? A1.email : E1,
      });
      expect(await w.auditEvents('contact_request.create')).toHaveLength(1);
      expect(await w.auditEvents('account.contact_change')).toHaveLength(1);
      // The lock stays (owner question 2, option (a)).
      const after = await w.accountRow(a1.id);
      for (const key of ['staff_locked_at', 'staff_locked_by', 'staff_lock_reason']) {
        expect(after?.[key], key).toEqual(locked?.[key]);
      }
      expect(after?.staff_locked_at).not.toBeNull();
    },
  );

  it('TC-R1-116-37 the lock and the unlock change no time and no state of the request', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const c = await w.c();
    const made = await create(m, pa1.cookie, createBody(a1.id, 'both'));
    expect(made.status, made.text).toBe(201);
    const jobs = await w.jobPayloads();
    const recipients = jobs.map(({ recipient }) => recipient).sort();
    expect(recipients).toEqual(expect.arrayContaining([A1.mobile, A1.email].sort()));
    const rows = await w.requests();
    await locks.lock(w, a1.id);
    expect(await w.requests()).toEqual(rows);
    expect(await w.jobPayloads()).toEqual(jobs);

    atSeconds(w, DAY_SECONDS - 0.001);
    expect((await postCodes(c, PERSON_1)).status).toBe(202);
    await expectNoNewCodes(w);
    expectInvalid(await postComplete(c, PERSON_1, { mobileCode: '000000', emailCode: '000000' }));
    atSeconds(w, DAY_SECONDS);
    const pair = await sendCodes(w, c, PERSON_1);
    await locks.unlock(w, a1.id);
    expect(await w.requests()).toEqual(rows);
    await locks.lock(w, a1.id);
    expect((await postComplete(c, PERSON_1, pair)).status).toBe(204);

    // A request that ended by time during the lock.
    const rm = await openFor(w, a1, 'email', { newEmail: 'n2@example.test' });
    // The control: a request of the same time of an account with no lock. Its codes are as old, and
    // they work 1 second before the end, so the end of the request gives the 422 and not the codes.
    const a2 = await w.candidate('A2');
    await openFor(w, a2, 'email', { newEmail: 'n3@example.test' });
    atSeconds(w, DAY_SECONDS + LIFE - 100);
    const late = await sendCodes(w, c, PERSON_1, { ip: ipn(5) });
    const control = await sendCodes(w, c, PERSON_2, { ip: ipn(6) });
    atSeconds(w, DAY_SECONDS + LIFE - 1);
    expect((await postComplete(c, PERSON_2, control, { ip: ipn(6) })).status).toBe(204);
    atSeconds(w, DAY_SECONDS + LIFE);
    expectInvalid(await postComplete(c, PERSON_1, late, { ip: ipn(5) }));
    expect((await requestState(w, rm.id)).state).toBe('waiting');
  });

  it('TC-R1-116-38 the public steps and the registration show no lock', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    await w.candidate('A3'); // no request
    const c = await w.c();
    await openFor(w, a1, 'mobile');
    await openFor(w, a2, 'mobile', { newMobile: '9876522222' });
    await locks.lock(w, a1.id);
    const wrong = { mobileCode: '000000', emailCode: '000000' };
    const other: Person = { registrationNo: 'WBPRB26R0000098', dateOfBirth: '2003-08-14' };
    await postCodes(c, other);
    await postComplete(c, other, wrong);
    const recorder = await recordWork(w, c);
    onTestFinished(() => {
      recorder.stop();
    });
    const seen = [];
    for (const [index, person] of [PERSON_1, PERSON_2, PERSON_3].entries()) {
      const ip = ipn(20 + index);
      const codes = await recorder.of(() => postCodes(c, person, { ip }));
      const complete = await recorder.of(() => postComplete(c, person, wrong, { ip }));
      expect(codes.res.status).toBe(202);
      expectInvalid(complete.res);
      seen.push([codes.res.text, withoutQueue(codes.before), withoutQueue(complete.before)]);
    }
    expect(seen[0]).toEqual(seen[1]);
    expect(seen[2]).toEqual(seen[1]);
    const starts = [];
    for (const { mobile } of [a1, a2]) {
      const res = await c.send('post', REG_START, {
        body: {
          name: 'Riya Ghosh',
          dateOfBirth: '2001-02-03',
          mobile,
          verificationToken: await w.tok('registration', 'sms', mobile, { direct: true }),
        },
      });
      starts.push(codeOf(res));
    }
    expect(starts[0]).toEqual(starts[1]);
  });

  it('TC-R1-116-39 the full flow of an account that a stranger took over', async () => {
    const w = world();
    // The stranger knows the password and holds the 2 contact values.
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const c = await w.c();
    const cookie = await w.login(c, A1.mobile, CANDIDATE_PASSWORD);
    await locks.lock(w, a1.id);
    expectError(await refuse(c, cookie), 401, 'unauthorized');
    expect((await create(m, pa1.cookie, createBody(a1.id, 'both'))).status).toBe(201);
    atSeconds(w, DAY_SECONDS);
    const pair = await sendCodes(w, c, PERSON_1);
    expect((await postComplete(c, PERSON_1, pair)).status).toBe(204);

    // Still locked.
    expectError(await loginFrom(c, N1, CANDIDATE_PASSWORD, ipn(1)), 403, STAFF_LOCKED);
    expectError(
      await completeReset(c, N1, await resetToken(w, N1), NEW_PASSWORD),
      422,
      'verification_invalid',
    );
    atSeconds(w, DAY_SECONDS + 100);
    await locks.unlock(w, a1.id);
    expectWrong401(await loginFrom(c, N1, CANDIDATE_PASSWORD, ipn(2)));
    expectWrong401(await loginFrom(c, A1.mobile, CANDIDATE_PASSWORD, ipn(3)));
    // The real first step of the reset: the code goes only to the new number.
    const resetCodes = async (): Promise<string[]> =>
      (await w.jobPayloads())
        .filter(({ templateCode }) => templateCode.startsWith('otp_password_reset'))
        .map(({ recipient }) => recipient);
    const known = (await resetCodes()).length;
    const asked = await c.send('post', RESET_OTP, { body: { login: PERSON_1.registrationNo } });
    expect(asked.status).toBe(202);
    await vi.waitFor(async () => {
      expect(await resetCodes()).toHaveLength(known + 1);
    });
    expect(new Set(await resetCodes())).toEqual(new Set([N1]));
    atSeconds(w, DAY_SECONDS + 300);
    const done = await completeReset(c, N1, await resetToken(w, N1), NEW_PASSWORD);
    expect(done.status, done.text).toBe(204);
    expect((await loginFrom(c, N1, NEW_PASSWORD, ipn(4))).status).toBe(200);
    expect((await m.send('get', CONTACT_REQUESTS, { cookie: pa1.cookie })).status).not.toBe(500);
  });
});
