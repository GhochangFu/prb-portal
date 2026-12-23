// The codes of the public step "complete" of a contact change request (R1-105): their life, their
// tries, their single use, and their binding to 1 request, 1 channel and this purpose. Each
// refusal gives the same 422.
import type { JobPayload } from '@prb/notify';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { CONTACT_OTP, CONTACT_VERIFY, RESET_OTP, contactToken, sendOf } from './account-flows.js';
import { IPB, P1, expectError, type AccountWorld, type ApiApp } from './account-world.js';
import {
  A1,
  A2,
  DAY,
  N1,
  NOBODY,
  PERSON_1,
  PERSON_2,
  at,
  contactOf,
  expectInvalid,
  expectNoNewCodes,
  openFor,
  otherJobs,
  postCodes,
  postComplete,
  requestState,
  seedA1,
  seedApplication,
  seedBoth,
  seedLink,
  sendCodes,
  tables,
  useContactRequestWorld,
  wrongOf,
  type CodePair,
  type SentCodes,
} from './contact-request-world.js';

const world = useContactRequestWorld();

const CHANGE = 'account.contact_change';
const WRONG = { mobileCode: '000000', emailCode: '000000' };

interface Setup {
  w: AccountWorld;
  c: ApiApp;
  accountId: string;
  requestId: string;
  sent: SentCodes;
}

// RM of A1 at T0, with its codes at T0.
async function codesOfRm(): Promise<Setup> {
  const w = world();
  const a1 = await seedA1(w);
  const rm = await openFor(w, a1, 'mobile');
  const c = await w.c();
  const sent = await sendCodes(w, c, PERSON_1);
  return { w, c, accountId: a1.id, requestId: rm.id, sent };
}

function wrongPair(sent: CodePair): CodePair {
  return { mobileCode: wrongOf(sent.mobileCode), emailCode: wrongOf(sent.emailCode) };
}

// The body of an error answer without the request ID.
function bodyOf(res: request.Response): Record<string, unknown> {
  return { ...(res.body as Record<string, unknown>), requestId: 'any' };
}

describe('the codes of the completion', () => {
  it('TC-R1-105-37 a set is valid until 1 ms before the end of its 600 s (a)', async () => {
    const { w, c, accountId, sent } = await codesOfRm();
    at(w, 599.999);
    expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
    expect((await contactOf(w, accountId)).mobile).toBe(N1);
  });

  it('TC-R1-105-37 a set is not valid at the end of its 600 s (b)', async () => {
    const { w, c, sent } = await codesOfRm();
    const before = await tables(w);
    at(w, 600);
    expectInvalid(await postComplete(c, PERSON_1, sent));
    expect(await tables(w)).toEqual(before);
  });

  it('TC-R1-105-37 a new set comes after 60 s and replaces the old set (c)', async () => {
    const { w, c, sent } = await codesOfRm();
    at(w, 59);
    expect((await postCodes(c, PERSON_1)).status).toBe(202);
    await expectNoNewCodes(w, 2);
    at(w, 60);
    const last = await sendCodes(w, c, PERSON_1);
    expectInvalid(await postComplete(c, PERSON_1, sent));
    expect((await postComplete(c, PERSON_1, last)).status).toBe(204);
  });

  it('TC-R1-105-38 the right pair completes after 4 wrong pairs, and 1 time only (a, c)', async () => {
    const { w, c, sent } = await codesOfRm();
    for (let n = 0; n < 4; n += 1) {
      expectInvalid(await postComplete(c, PERSON_1, wrongPair(sent)));
    }
    expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
    const before = await tables(w);
    const notices = (await otherJobs(w)).length;
    expect(notices).toBe(3); // 2 SMS and 1 e-mail

    expectInvalid(await postComplete(c, PERSON_1, sent));
    expect(await tables(w)).toEqual(before);
    expect(await w.auditEvents(CHANGE)).toHaveLength(1);
    expect(await otherJobs(w)).toHaveLength(notices);
  });

  it('TC-R1-105-38 the right pair is refused after 5 wrong pairs (b)', async () => {
    const { w, c, requestId, sent } = await codesOfRm();
    const before = await tables(w);
    for (let n = 0; n < 5; n += 1) {
      expectInvalid(await postComplete(c, PERSON_1, wrongPair(sent)));
    }
    expectInvalid(await postComplete(c, PERSON_1, sent));
    expect(await tables(w)).toEqual(before);
    expect((await requestState(w, requestId)).state).toBe('waiting');
  });

  it('TC-R1-105-38 the answer does not tell which code is wrong (d)', async () => {
    const { w, c, sent } = await codesOfRm();
    const before = await tables(w);
    const counts = await w.auditCounts();
    const wrong = wrongPair(sent);
    const answers = [
      await postComplete(c, PERSON_1, { ...sent, emailCode: wrong.emailCode }),
      await postComplete(c, PERSON_1, { ...sent, mobileCode: wrong.mobileCode }),
      await postComplete(c, NOBODY, WRONG),
    ];
    for (const res of answers) {
      expectInvalid(res);
      expect(bodyOf(res)).toEqual({ error: 'otp_invalid', requestId: 'any' });
    }
    expect(await tables(w)).toEqual(before);
    expect(await w.auditCounts()).toEqual(counts);
  });

  it('TC-R1-105-39 a code is valid only for its own request, its own channel and this purpose', async () => {
    const w = world();
    const [a1, a2] = await seedBoth(w);
    const rm = await openFor(w, a1, 'mobile');
    await openFor(w, a2, 'mobile', { newMobile: '9876522222' });
    await w.startW();
    const c = await w.c();

    // The code of the self-service change of A1 to N1 (the mobile number of RM), not used.
    const cookie = await w.login(c, A1.mobile, P1);
    const sms = { channel: 'sms', newValue: N1 } as const;
    const oldToken = await contactToken(w, sendOf(c), cookie, {
      ...sms,
      target: 'old',
      to: A1.mobile,
    });
    const otp = await c.send('post', CONTACT_OTP, {
      cookie,
      body: { ...sms, target: 'new', oldToken },
    });
    expect(otp.status).toBe(202);
    // The code of a password reset of A1 (the resend time of a recipient is 60 s).
    at(w, 61);
    const reset = await c.send('post', RESET_OTP, { body: { login: PERSON_1.registrationNo } });
    expect(reset.status).toBe(202);
    const jobs = await w.jobPayloads();
    const codeOf = (match: (job: JobPayload) => boolean): string => {
      const code = jobs.find(match)?.variables.code;
      if (code === undefined) throw new Error('no code');
      return code;
    };
    const changeCode = codeOf(
      (job) => job.templateCode === 'otp_contact_change_sms' && job.recipient === N1,
    );
    const resetCode = codeOf((job) => job.templateCode === 'otp_password_reset_sms');

    const one = await sendCodes(w, c, PERSON_1);
    const two = await sendCodes(w, c, PERSON_2);
    expect([one.mobile, one.email]).toEqual([N1, A1.email]);
    expect([two.mobile, two.email]).toEqual(['9876522222', A2.email]);
    const before = await tables(w);
    for (const pair of [
      two,
      { mobileCode: one.emailCode, emailCode: one.mobileCode },
      { ...one, mobileCode: changeCode },
      { ...one, mobileCode: resetCode },
    ]) {
      expectInvalid(await postComplete(c, PERSON_1, pair));
    }
    // A code of RM in the self-service verify.
    const verify = await c.send('post', CONTACT_VERIFY, {
      cookie,
      body: { ...sms, target: 'new', code: one.mobileCode },
    });
    expectError(verify, 422, 'otp_invalid');
    expect(await tables(w)).toEqual(before);

    // The codes of a request that a new request with the same values replaced.
    const next = await openFor(w, a1, 'mobile', { replaces: rm.id });
    expect(await requestState(w, rm.id)).toEqual({ state: 'invalid', endReason: 'replaced' });
    expectInvalid(await postComplete(c, PERSON_1, one));
    expect((await requestState(w, next.id)).state).toBe('waiting');
    expect(await contactOf(w, a1.id)).toMatchObject({ mobile: A1.mobile, email: A1.email });
    expect(await contactOf(w, a2.id)).toMatchObject({ mobile: A2.mobile, email: A2.email });
  });

  it('TC-R1-105-21 a request with no warning does not complete (complete)', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const stopped = await openFor(w, a1, 'both', { warn: false });
    const c = await w.c();
    at(w, DAY);
    const before = await tables(w);
    expect((await postCodes(c, PERSON_1)).status).toBe(202);
    expectInvalid(await postComplete(c, PERSON_1, WRONG));
    expect(await tables(w)).toEqual(before);
    expect((await requestState(w, stopped.id)).state).toBe('waiting');
  });

  it('TC-R1-105-28 a hold or a link after the codes stops the change of the account (complete)', async () => {
    const w = world();
    const [a1, a2] = await seedBoth(w);
    await openFor(w, a1, 'mobile');
    await openFor(w, a2, 'mobile', { newMobile: '9876522222' });
    const c = await w.c();
    const cookie = await w.login(c, A1.mobile, P1);
    const one = await sendCodes(w, c, PERSON_1);
    const two = await sendCodes(w, c, PERSON_2);
    const { accounts } = await tables(w);

    await seedApplication(w, a1.id, 'held');
    expectInvalid(await postComplete(c, PERSON_1, one));
    await seedLink(w, a1.id, a2.id);
    expectInvalid(await postComplete(c, PERSON_2, two));
    expect((await tables(w)).accounts).toEqual(accounts);
    expect(await w.auditEvents(CHANGE)).toEqual([]);
    expect(await otherJobs(w)).toEqual([]);
    expect((await c.send('get', '/candidate/v1/account', { cookie })).status).toBe(200);
  });

  it('TC-R1-105-43 the 2 public routes share the limit of 30 requests of an address (complete)', async () => {
    const w = world();
    const c = await w.c();
    at(w, 0);
    for (let n = 0; n < 15; n += 1) {
      const person = { ...NOBODY, registrationNo: `WBPRB26R00000${String(n + 40)}` };
      expect((await postCodes(c, person, { ip: IPB })).status).toBe(202);
      expectInvalid(await postComplete(c, person, WRONG, { ip: IPB }));
    }
    const res = await postComplete(c, NOBODY, WRONG, { ip: IPB });
    expectError(res, 429, 'too_many_requests');
    expect(res.headers['retry-after']).toBe('600');
    expectInvalid(await postComplete(c, NOBODY, WRONG));
  });
});
