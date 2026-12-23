// The limits of the public contact request steps for 1 account and for 1 request (R1-105, reading
// 8 and ruling R2): 5 codes and 10 completes of a registration number with its date of birth in 1
// hour, 10 sets and 20 tries of 1 request. They are silent: the answer stays 202 or 422, for a
// real number and for an unknown number. No limit stops another account or a log-in.
import type { CandidateAccount } from '@prb/accounts';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { accountSubjects } from '../src/account/session/login-attempts.store.js';
import { ACC, eventsOf, type AccountWorld, type ApiApp } from './account-world.js';
import {
  A1,
  N1,
  NOBODY,
  PERSON_1,
  PERSON_2,
  at,
  contactOf,
  expectInvalid,
  expectNoNewCodes,
  openFor,
  postCodes,
  postComplete,
  requestState,
  seedBoth,
  sendCodes,
  useContactRequestWorld,
  wrongOf,
  type CodePair,
  type Person,
} from './contact-request-world.js';
import { ipn, runtimeOf } from './login-lock-world.js';

const world = useContactRequestWorld();

const HOUR = 3600;
const N2 = '9876522222';
const WRONG = { mobileCode: '000000', emailCode: '000000' };
// The hour of the limit of an account is an hour of the clock: T0 is 06:30, so the next one starts
// at T0+1800.
const NEXT_HOUR = 1800;

interface Setup {
  w: AccountWorld;
  c: ApiApp;
  a1: CandidateAccount;
  a2: CandidateAccount;
  requestId: string; // RM of A1
}

// A1 with RM, and A2 with a request for its mobile number.
async function setup(): Promise<Setup> {
  const w = world();
  const [a1, a2] = await seedBoth(w);
  const rm = await openFor(w, a1, 'mobile');
  await openFor(w, a2, 'mobile', { newMobile: N2 });
  return { w, c: await w.c(), a1, a2, requestId: rm.id };
}

const wrongPair = (sent: CodePair): CodePair => ({
  mobileCode: wrongOf(sent.mobileCode),
  emailCode: wrongOf(sent.emailCode),
});

function expectAccepted(res: request.Response): void {
  expect(res.status, res.text).toBe(202);
  expect(res.text).toBe(ACC);
}

// The body of an answer without the request ID.
const textOf = (res: request.Response): string =>
  `${String(res.status)} ${res.text.replaceAll(res.headers['x-request-id'] ?? '', 'any')}`;

// The codes and the completion of A2 work as before.
async function expectSecondCompletes({ w, c, a2 }: Setup, ip: string): Promise<void> {
  const sent = await sendCodes(w, c, PERSON_2, { ip });
  expect((await postComplete(c, PERSON_2, sent, { ip })).status).toBe(204);
  expect((await contactOf(w, a2.id)).mobile).toBe(N2);
}

// The log-in of A1 has no lock and no delay, and no try of the log-in limit was counted.
async function expectNoLock({ w, c, a1 }: Setup): Promise<void> {
  const { loginLimit } = runtimeOf(c);
  const subjects = accountSubjects(a1);
  expect(subjects).toHaveLength(3);
  for (const subject of subjects) expect(await loginLimit.lockActive(subject)).toBe(false);
  expect(await w.keys('login:lim:*')).toEqual([]);
}

async function expectUnchanged({ w, a1, requestId }: Setup): Promise<void> {
  expect(await contactOf(w, a1.id)).toMatchObject({ mobile: A1.mobile, email: A1.email });
  expect(await requestState(w, requestId)).toEqual({ state: 'waiting', endReason: null });
}

describe('the limits of the public steps', () => {
  it('TC-R1-105-49 (log) a refused try gives 1 log line, the same for a real and an unknown account', async () => {
    const { w, c } = await setup();
    const sent = await sendCodes(w, c, PERSON_1, { ip: ipn(1) });
    const lines = () => eventsOf(c, 'contact_request_code_refused');
    const real = await postComplete(c, PERSON_1, wrongPair(sent), { ip: ipn(2) });
    const unknown = await postComplete(c, NOBODY, WRONG, { ip: ipn(3) });
    for (const res of [real, unknown]) expectInvalid(res);
    expect(lines()).toHaveLength(2);
    expect(lines()[0]).toMatchObject({ ip: ipn(2), requestId: real.headers['x-request-id'] });
    expect(lines()[1]).toMatchObject({ ip: ipn(3), requestId: unknown.headers['x-request-id'] });
    // The 2 lines have the same keys: the log does not show which account exists.
    expect(Object.keys(lines()[0] ?? {}).sort()).toEqual(Object.keys(lines()[1] ?? {}).sort());

    // A right pair gives no such line.
    expect((await postComplete(c, PERSON_1, sent, { ip: ipn(4) })).status).toBe(204);
    expect(lines()).toHaveLength(2);
  });

  it('TC-R1-105-49 (log of the address) the limit of the address gives 1 log line for each 429', async () => {
    const { c } = await setup();
    let res = await postComplete(c, NOBODY, WRONG, { ip: ipn(1) });
    for (let n = 0; n < 200 && res.status !== 429; n += 1) {
      res = await postComplete(c, NOBODY, WRONG, { ip: ipn(1) });
    }
    expect(res.status).toBe(429);
    const limited = eventsOf(c, 'contact_request_limited');
    expect(limited).toHaveLength(1);
    expect(limited[0]).toMatchObject({ ip: ipn(1), requestId: res.headers['x-request-id'] });
  });

  it('TC-R1-105-49 (a) the 6th codes of an account in 1 hour send nothing, and A2 gets its codes', async () => {
    const s = await setup();
    const { w, c } = s;
    for (let n = 0; n < 5; n += 1) {
      at(w, n * 60);
      await sendCodes(w, c, PERSON_1, { ip: ipn(n + 1) });
    }
    at(w, 300);
    expectAccepted(await postCodes(c, PERSON_1, { ip: ipn(6) }));
    await expectNoNewCodes(w, 10);
    await expectSecondCompletes(s, ipn(7));
    await expectNoLock(s);
    // The next hour: the codes go out again.
    at(w, NEXT_HOUR);
    await sendCodes(w, c, PERSON_1, { ip: ipn(8) });
  });

  it('TC-R1-105-49 (b) after 10 wrong pairs in 1 hour the right pair of a new set is refused', async () => {
    const s = await setup();
    const { w, c, a1 } = s;
    const start = NEXT_HOUR - 180;
    for (let set = 0; set < 2; set += 1) {
      at(w, start + set * 60);
      const ip = ipn(set + 1);
      const sent = await sendCodes(w, c, PERSON_1, { ip });
      for (let n = 0; n < 5; n += 1) {
        expectInvalid(await postComplete(c, PERSON_1, wrongPair(sent), { ip }));
      }
    }
    at(w, start + 120);
    const third = await sendCodes(w, c, PERSON_1, { ip: ipn(3) });
    expectInvalid(await postComplete(c, PERSON_1, third, { ip: ipn(3) }));
    await expectUnchanged(s);
    await expectSecondCompletes(s, ipn(4));
    await expectNoLock(s);
    // The same pair in the next hour: only the limit of the account refused it.
    at(w, NEXT_HOUR);
    expect((await postComplete(c, PERSON_1, third, { ip: ipn(3) })).status).toBe(204);
    expect((await contactOf(w, a1.id)).mobile).toBe(N1);
  });

  it('TC-R1-105-49 (c) the 11th set of a request sends nothing', async () => {
    const s = await setup();
    const { w, c } = s;
    for (let n = 0; n < 10; n += 1) {
      at(w, n * 2 * HOUR);
      await sendCodes(w, c, PERSON_1, { ip: ipn(n + 1) });
    }
    at(w, 20 * HOUR);
    expectAccepted(await postCodes(c, PERSON_1, { ip: ipn(11) }));
    await expectNoNewCodes(w, 20);
    await expectSecondCompletes(s, ipn(12));
    await expectNoLock(s);
  });

  it('TC-R1-105-49 (d) after 20 wrong pairs of a request the right pair is refused', async () => {
    const s = await setup();
    const { w, c } = s;
    for (let set = 0; set < 5; set += 1) {
      at(w, set * 4 * HOUR);
      const ip = ipn(set + 1);
      const sent = await sendCodes(w, c, PERSON_1, { ip });
      for (let n = 0; n < 4; n += 1) {
        expectInvalid(await postComplete(c, PERSON_1, wrongPair(sent), { ip }));
      }
    }
    at(w, 20 * HOUR);
    const last = await sendCodes(w, c, PERSON_1, { ip: ipn(6) });
    expectInvalid(await postComplete(c, PERSON_1, last, { ip: ipn(6) }));
    await expectUnchanged(s);
    await expectSecondCompletes(s, ipn(7));
    await expectNoLock(s);
  });

  it('TC-R1-105-49 (e) an unknown number gets the same answers at the same limits', async () => {
    const { w, c } = await setup();
    const answersOf = async (person: Person, first: number): Promise<string[]> => {
      const answers: string[] = [];
      for (let n = 0; n < 6; n += 1) {
        at(w, n * 60);
        answers.push(textOf(await postCodes(c, person, { ip: ipn(first + n) })));
      }
      for (let n = 0; n < 11; n += 1) {
        const ip = ipn(first + 10 + n);
        answers.push(textOf(await postComplete(c, person, WRONG, { ip })));
      }
      return answers;
    };
    const real = await answersOf(PERSON_1, 1);
    const unknown = await answersOf(NOBODY, 101);
    expect(unknown).toEqual(real);
    expect(new Set(real.slice(0, 6))).toEqual(new Set([`202 ${ACC}`]));
    expect(new Set(real.slice(6))).toEqual(
      new Set([`422 ${JSON.stringify({ error: 'otp_invalid', requestId: 'any' })}`]),
    );
  });

  it('TC-R1-105-49 a wrong date of birth does not use the limit of the candidate (ruling R2)', async () => {
    const s = await setup();
    const { w, c, a1 } = s;
    const other = { ...PERSON_1, dateOfBirth: '2003-08-15' };
    for (let n = 0; n < 6; n += 1) {
      at(w, n * 60);
      expectAccepted(await postCodes(c, other, { ip: ipn(n + 1) }));
    }
    for (let n = 0; n < 11; n += 1) {
      expectInvalid(await postComplete(c, other, WRONG, { ip: ipn(n + 11) }));
    }
    await expectNoNewCodes(w);
    const sent = await sendCodes(w, c, PERSON_1, { ip: ipn(31) });
    expect((await postComplete(c, PERSON_1, sent, { ip: ipn(31) })).status).toBe(204);
    expect((await contactOf(w, a1.id)).mobile).toBe(N1);
    await expectNoLock(s);
  });
});
