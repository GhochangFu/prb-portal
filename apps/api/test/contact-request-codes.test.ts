// The public step "codes" of a contact change request (R1-105): POST
// /candidate/v1/contact-request/codes. The answer is always the same 202. The 2 codes go out only
// for an open request with its warnings in the queue, after its wait, and with no hold and no link.
import { withAudit } from '@prb/audit';
import { endRequest } from '@prb/contact-requests';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { solutionOf, sendOf } from './account-flows.js';
import {
  ACC,
  IPB,
  IPC,
  eventsOf,
  expectError,
  expectNoSecret,
  type ApiApp,
} from './account-world.js';
import {
  A1,
  DAY,
  E1,
  N1,
  NOBODY,
  PERSON_1,
  appDb,
  at,
  codeJobs,
  expectNoNewCodes,
  openFor,
  pairKeyOf,
  postCodes,
  requestState,
  seedApplication,
  seedA1,
  seedBoth,
  seedContext,
  seedLink,
  sendCodes,
  useContactRequestWorld,
  type Person,
} from './contact-request-world.js';
import { runtimeOf } from './login-lock-world.js';

const world = useContactRequestWorld();

function expectAccepted(res: request.Response): void {
  expect(res.status, res.text).toBe(202);
  expect(res.text).toBe(ACC);
}

async function accepted(
  c: ApiApp,
  person: Person,
  options: { ip?: string; botCheck?: unknown } = {},
): Promise<void> {
  expectAccepted(await postCodes(c, person, options));
}

describe('the codes of a contact change request', () => {
  it('TC-R1-105-33 no code goes out before the end of the wait of 24 hours', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const rb = await openFor(w, a1, 'both');
    const c = await w.c();

    for (const seconds of [0, DAY - 0.001]) {
      at(w, seconds);
      await accepted(c, PERSON_1);
      await expectNoNewCodes(w);
      expect(await w.keys(pairKeyOf(w, rb.id))).toEqual([]);
    }
    // The early requests started no resend time of the request: this set goes out.
    at(w, DAY);
    const sent = await sendCodes(w, c, PERSON_1);
    expect([sent.mobile, sent.email]).toEqual([N1, E1]);
    expect(await codeJobs(w)).toHaveLength(2);
    expect(await w.keys(pairKeyOf(w, rb.id))).toHaveLength(1);
    expect(await requestState(w, rb.id)).toEqual({ state: 'waiting', endReason: null });
    expectNoSecret(c.logs.text, [
      sent.mobileCode,
      sent.emailCode,
      N1,
      E1,
      A1.mobile,
      A1.email,
      PERSON_1.registrationNo,
      PERSON_1.dateOfBirth,
    ]);
  });

  it('TC-R1-105-33 a failure of the queue gives the same 202, 1 log line, and a set that is gone', async () => {
    const w = world();
    const rm = await openFor(w, await seedA1(w), 'mobile');
    const c = await w.c();
    const enqueue = vi
      .spyOn(runtimeOf(c).notifier, 'enqueue')
      .mockRejectedValue(new Error(`no answer for ${N1}`));

    const res = await postCodes(c, PERSON_1);
    expectAccepted(res);
    await vi.waitFor(() => {
      expect(eventsOf(c, 'contact_request_code_enqueue_failed')).toHaveLength(1);
    });
    expect(eventsOf(c, 'contact_request_code_enqueue_failed')[0]).toMatchObject({
      errorName: 'Error',
      requestId: res.headers['x-request-id'],
    });
    await vi.waitFor(async () => {
      expect(await w.keys(pairKeyOf(w, rm.id))).toEqual([]);
    });
    expectNoSecret(c.logs.text, [N1, A1.email]);

    // The cooldown is gone too: the next request at the same time sends a new set.
    enqueue.mockRestore();
    await sendCodes(w, c, PERSON_1);
  });

  it('TC-R1-105-21 a request with no warning sends no code at any time (codes)', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const c = await w.c();

    // The process stopped after the commit of the request: warned_at is null.
    const stopped = await openFor(w, a1, 'both', { warn: false });
    expect(stopped.warnedAt).toBeNull();
    for (const seconds of [DAY, 2 * DAY]) {
      at(w, seconds);
      await accepted(c, PERSON_1);
      await expectNoNewCodes(w);
      expect(await w.keys(pairKeyOf(w, stopped.id))).toEqual([]);
    }
    expect(await requestState(w, stopped.id)).toEqual({ state: 'waiting', endReason: null });

    // The queue refused a warning: the request ended as notice_failed.
    await withAudit(appDb(w), seedContext(), (trx) =>
      endRequest(trx, {
        id: stopped.id,
        state: 'invalid',
        endReason: 'notice_failed',
        now: w.now(),
      }),
    );
    at(w, 2 * DAY + 3600);
    await accepted(c, PERSON_1);
    await expectNoNewCodes(w);
  });

  it('TC-R1-105-28 a hold or a link sends no code and leaves the request open (codes)', async () => {
    const w = world();
    const [a1, a2] = await seedBoth(w);
    const rm = await openFor(w, a1, 'mobile');
    const c = await w.c();

    await seedApplication(w, a1.id, 'held');
    await accepted(c, PERSON_1);
    await expectNoNewCodes(w);

    // The hold is released: the codes go out.
    await seedApplication(w, a1.id, 'submitted');
    await sendCodes(w, c, PERSON_1);

    await seedLink(w, a1.id, a2.id);
    at(w, 60);
    await accepted(c, PERSON_1);
    await expectNoNewCodes(w, 2);
    expect(await requestState(w, rm.id)).toEqual({ state: 'waiting', endReason: null });
  });

  it('TC-R1-105-43 the codes need the bot check above its free limit', async () => {
    const w = world();
    w.configure({ BOT_CHECK_IP_FREE: '1' });
    await openFor(w, await seedA1(w), 'mobile');
    const c = await w.c();

    await accepted(c, NOBODY);
    for (const person of [PERSON_1, NOBODY]) {
      expectError(await postCodes(c, person), 428, 'bot_check_required');
    }
    await expectNoNewCodes(w);

    const botCheck = await solutionOf(sendOf(c), 'otp_request');
    await accepted(c, PERSON_1, { botCheck });
    await vi.waitFor(async () => {
      expect(await codeJobs(w)).toHaveLength(2);
    });
    // The solution is valid 1 time.
    expectError(await postCodes(c, PERSON_1, { botCheck }), 428, 'bot_check_required');
  });

  it('TC-R1-105-43 an address has 30 requests in 600 s, for a real and for an unknown number', async () => {
    const w = world();
    await openFor(w, await seedA1(w), 'mobile');
    const c = await w.c();

    for (let n = 1; n <= 30; n += 1) {
      const registrationNo = `WBPRB26R00000${String(n + 40)}`;
      await accepted(c, { ...NOBODY, registrationNo }, { ip: IPB });
    }
    at(w, 10);
    for (const person of [PERSON_1, NOBODY]) {
      const res = await postCodes(c, person, { ip: IPB });
      expectError(res, 429, 'too_many_requests');
      expect(res.headers['retry-after']).toBe('590');
    }
    await expectNoNewCodes(w);
    await accepted(c, NOBODY, { ip: IPC });
    at(w, 599.999);
    const last = await postCodes(c, NOBODY, { ip: IPB });
    expectError(last, 429, 'too_many_requests');
    expect(last.headers['retry-after']).toBe('1');
    at(w, 600);
    await accepted(c, NOBODY, { ip: IPB });
    // The keys of the limit hold no address.
    expect((await w.keys('cr:ip:*')).filter((key) => key.includes(IPB))).toEqual([]);
  });
});
