// The races of the completion of a contact change request (R1-105): 2 completions at the same
// time, and a log-in that started before the completion.
import { describe, expect, it } from 'vitest';
import type { PasswordHasher } from '../src/account/account.runtime.js';
import { P1, SESSION, expectError, sessionCookiesOf, sessionKeys } from './account-world.js';
import {
  A1,
  PERSON_1,
  at,
  contactOf,
  expectInvalid,
  openFor,
  otherJobs,
  postComplete,
  requestState,
  seedA1,
  sendCodes,
  useContactRequestWorld,
} from './contact-request-world.js';

const world = useContactRequestWorld();

const CHANGE = 'account.contact_change';
const RUNS = 20;
// Each run is in its own hour: the limits of the account count for 1 hour.
const STEP_SECONDS = 3600;

describe('the races of the completion', () => {
  it('TC-R1-105-57 the same completion 2 times at the same time changes the account 1 time', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const c = await w.c();
    const updates = async () =>
      (await w.auditChanges('candidate_account')).filter((row) => row.operation === 'UPDATE');

    for (let run = 1; run <= RUNS; run += 1) {
      at(w, run * STEP_SECONDS);
      const newMobile = `98765${String(20_000 + run)}`;
      const made = await openFor(w, a1, 'mobile', { newMobile });
      const sent = await sendCodes(w, c, PERSON_1);
      const answers = await Promise.all([
        postComplete(c, PERSON_1, sent),
        postComplete(c, PERSON_1, sent),
      ]);
      const done = answers.filter((res) => res.status === 204);
      expect(done, answers.map((res) => res.text).join()).toHaveLength(1);
      for (const res of answers) if (res.status !== 204) expectInvalid(res);

      expect(await contactOf(w, a1.id)).toEqual({
        mobile: newMobile,
        email: A1.email,
        updatedAt: w.now(),
      });
      expect((await requestState(w, made.id)).state).toBe('completed');
      expect(await w.auditEvents(CHANGE)).toHaveLength(run);
      expect(await updates()).toHaveLength(run);
      // 2 SMS to the old and to the new number, and 1 e-mail.
      expect(await otherJobs(w)).toHaveLength(run * 5);
    }
  });

  it('TC-R1-105-58 a log-in that checked the password before the completion makes no session', async () => {
    const w = world();
    const a1 = await seedA1(w);
    await openFor(w, a1, 'mobile');
    let checked: () => void = () => undefined;
    let goOn: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => {
      checked = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      goOn = resolve;
    });
    const c = await w.c({
      hasher: (inner: PasswordHasher): PasswordHasher => ({
        hash: (password) => inner.hash(password),
        async verify(stored, password) {
          const right = await inner.verify(stored, password);
          checked();
          await gate;
          return right;
        },
        needsRehash: (stored) => inner.needsRehash(stored),
        dummyHash: inner.dummyHash,
      }),
    });
    const sent = await sendCodes(w, c, PERSON_1);

    const login = c
      .send('post', SESSION, { body: { login: PERSON_1.registrationNo, password: P1 } })
      .then((res) => res);
    await stopped;
    const done = await postComplete(c, PERSON_1, sent);
    goOn();
    const late = await login;
    expect(done.status, done.text).toBe(204);
    expectError(late, 401, 'unauthorized');
    expect(sessionCookiesOf(late)).toEqual([]);
    expect(await sessionKeys(w)).toEqual([]);
  });
});
