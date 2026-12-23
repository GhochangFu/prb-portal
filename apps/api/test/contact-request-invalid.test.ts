// The reasons that end an open contact change request with no change of its account (R1-105): a
// new request that replaces it, another change of a contact value, a hold, a link, and a new value
// that another account took. The browser gets the same 422 as for a wrong code. Only a completion
// with the 2 right codes ends a request as on_hold, linked or value_taken (ruling R6), with the
// audit event contact_request.invalidate.
import { withAudit } from '@prb/audit';
import { endRequest } from '@prb/contact-requests';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { CONTACT_CHANGE, contactToken, registrationFlow, sendOf } from './account-flows.js';
import { ACC, ACCOUNT, P1, P2, type AccountWorld, type ApiApp } from './account-world.js';
import {
  codeOf,
  create,
  createBody,
  stateOf,
  useContactAdminWorld,
} from './contact-request-admin-world.js';
import {
  A1,
  A2,
  DAY,
  E1,
  N1,
  PERSON_1,
  PERSON_2,
  appDb,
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
  seedContext,
  seedLink,
  sendCodes,
  tables,
  useContactRequestWorld,
  wrongOf,
  type SentCodes,
} from './contact-request-world.js';
import { runtimeOf } from './login-lock-world.js';

const CHANGE = 'account.contact_change';
const INVALIDATE = 'contact_request.invalidate';
const N2 = '9876522222';
const OWN_MOBILE = '9876533333'; // the new value of a self-service change
const OWN_EMAIL = 'own.a1@example.test';
const WAITING = { state: 'waiting', endReason: null };
const COMPLETED = { state: 'completed', endReason: null };

const invalid = (endReason: string) => ({ state: 'invalid', endReason });

// The body of an error answer without the request ID.
function bodyOf(res: request.Response): Record<string, unknown> {
  return { ...(res.body as Record<string, unknown>), requestId: 'any' };
}

// The self-service change of the account of the cookie, ready to send: its 2 tokens are valid.
async function selfService(
  w: AccountWorld,
  c: ApiApp,
  cookie: string,
  channel: 'sms' | 'email',
  from: string,
  newValue: string,
): Promise<() => Promise<request.Response>> {
  // The codes of the request can go to the same address: W sends them before the codes of the
  // self-service change, so that contactToken reads the right message.
  await w.startW();
  await w.idle();
  const change = { channel, newValue };
  const oldToken = await contactToken(w, sendOf(c), cookie, { ...change, target: 'old', to: from });
  const newToken = await contactToken(w, sendOf(c), cookie, {
    ...change,
    target: 'new',
    to: newValue,
    oldToken,
  });
  return () =>
    c
      .send('post', CONTACT_CHANGE, { cookie, body: { ...change, oldToken, newToken } })
      .then((res) => res);
}

// The 1 event of the end of the request: no staff actor, and only the reason as a value.
async function expectInvalidated(
  w: AccountWorld,
  requestId: string,
  reason: string,
  res: request.Response,
): Promise<void> {
  expect(await requestState(w, requestId)).toEqual(invalid(reason));
  const events = await w.auditEvents(INVALIDATE);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    actor_id: null,
    actor_role: 'anonymous',
    object_type: 'contact_request',
    object_id: requestId,
    old_value: null,
    new_value: { reason },
    request_id: res.headers['x-request-id'],
  });
}

describe('a request that a new request replaces', () => {
  const world = useContactAdminWorld();

  it('TC-R1-105-24 the new request replaces the open one on purpose only, and has its own wait', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const made = await create(m, pa1.cookie, createBody(a1.id, 'both'));
    expect(made.status, made.text).toBe(201);
    const rb = (made.body as { id: string }).id;
    const c = await w.c();

    at(w, 80_000);
    const pa2 = await w.signedIn(m, 'PA2');
    const body = createBody(a1.id, 'both', { newMobile: N2 });
    const before = await stateOf(w);
    expect(codeOf(await create(m, pa2.cookie, body))).toEqual([409, 'request_open']);
    expect(await stateOf(w)).toEqual(before);

    const next = await create(m, pa2.cookie, { ...body, replaces: rb });
    expect(next.status, next.text).toBe(201);
    const rb2 = (next.body as { id: string }).id;
    expect(await requestState(w, rb)).toEqual(invalid('replaced'));
    expect(await requestState(w, rb2)).toEqual(WAITING);
    // An end as replaced has no event of its own (ruling R9).
    expect(await w.auditEvents(INVALIDATE)).toEqual([]);
    // The warnings of RB2 go to the old values again: the same jobs as for RB.
    const warned = (jobs: { templateCode: string; recipient: string }[]) =>
      jobs
        .filter((job) => [A1.mobile, A1.email].includes(job.recipient))
        .map((job) => `${job.templateCode} ${job.recipient}`)
        .sort();
    const first = warned(before.jobs);
    expect(first.some((job) => job.endsWith(A1.mobile))).toBe(true);
    expect(first.some((job) => job.endsWith(A1.email))).toBe(true);
    expect(warned(await w.jobPayloads())).toEqual([...first, ...first].sort());

    // The end of the wait of RB: no part of it counts for RB2.
    for (const seconds of [DAY, 80_000 + DAY - 0.001]) {
      at(w, seconds);
      const res = await postCodes(c, PERSON_1);
      expect(res.status).toBe(202);
      expect(res.text).toBe(ACC);
      await expectNoNewCodes(w);
    }
    at(w, 80_000 + DAY);
    const sent = await sendCodes(w, c, PERSON_1);
    expect([sent.mobile, sent.email]).toEqual([N2, E1]);
    expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
    expect(await contactOf(w, a1.id)).toMatchObject({ mobile: N2, email: E1 });
    expect(await requestState(w, rb2)).toEqual(COMPLETED);
    expect(await requestState(w, rb)).toEqual(invalid('replaced'));
  });
});

describe('a request that becomes invalid', () => {
  const world = useContactRequestWorld();

  it.each([
    ['a', 'sms', A1.mobile, OWN_MOBILE],
    ['b', 'email', A1.email, OWN_EMAIL],
  ] as const)(
    'TC-R1-105-26 (%s) a self-service change of a contact value (%s) ends the request in its transaction',
    async (_part, channel, from, to) => {
      const w = world();
      const a1 = await seedA1(w);
      const rm = await openFor(w, a1, 'mobile');
      const c = await w.c();
      const cookie = await w.login(c, A1.mobile, P1);
      const sent = await sendCodes(w, c, PERSON_1);
      const change = await selfService(w, c, cookie, channel, from, to);

      const changed = await change();
      expect(changed.status, changed.text).toBe(204);
      expect(await requestState(w, rm.id)).toEqual(invalid('value_changed'));
      const row = (await w.auditChanges('contact_request')).at(-1);
      expect(row).toMatchObject({
        operation: 'UPDATE',
        request_id: changed.headers['x-request-id'],
        new_row: { id: rm.id, state: 'invalid', end_reason: 'value_changed' },
      });

      const before = await tables(w);
      expectInvalid(await postComplete(c, PERSON_1, sent));
      expect(await tables(w)).toEqual(before);
      expect(await contactOf(w, a1.id)).toMatchObject(
        channel === 'sms' ? { mobile: to, email: A1.email } : { mobile: A1.mobile, email: to },
      );
      expect(await w.auditEvents(CHANGE)).toHaveLength(1);
      expect(await w.auditEvents(INVALIDATE)).toEqual([]);
    },
  );

  it('TC-R1-105-26 (c) a direct change of the row ends the request', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const rm = await openFor(w, a1, 'mobile');
    const c = await w.c();
    const sent = await sendCodes(w, c, PERSON_1);
    await w.central((client) =>
      client.query('update public.candidate_account set mobile = $2 where id = $1', [
        a1.id,
        OWN_MOBILE,
      ]),
    );
    expect(await requestState(w, rm.id)).toEqual(invalid('value_changed'));
    const before = await tables(w);
    expectInvalid(await postComplete(c, PERSON_1, sent));
    expect(await tables(w)).toEqual(before);
    expect(await contactOf(w, a1.id)).toMatchObject({ mobile: OWN_MOBILE, email: A1.email });
    expect(await w.auditEvents(CHANGE)).toEqual([]);
  });

  it('TC-R1-105-26 (c) a changed value that no trigger saw ends the request at the complete', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const rm = await openFor(w, a1, 'mobile');
    const c = await w.c();
    const sent = await sendCodes(w, c, PERSON_1);
    await w.pg.guardOff('prb_central', (client) =>
      client.query('update public.candidate_account set mobile = $2 where id = $1', [
        a1.id,
        OWN_MOBILE,
      ]),
    );
    expect(await requestState(w, rm.id)).toEqual(WAITING);
    const res = await postComplete(c, PERSON_1, sent);
    expectInvalid(res);
    await expectInvalidated(w, rm.id, 'value_changed', res);
    expect(await contactOf(w, a1.id)).toMatchObject({ mobile: OWN_MOBILE, email: A1.email });
    expect(await w.auditEvents(CHANGE)).toEqual([]);
  });

  it('TC-R1-105-27 of a completion and a self-service change at the same time, exactly 1 changes the row', async () => {
    // Runs 0 and 1 send the 2 one after the other, so that each side wins at least 1 time. The other
    // 20 runs send them at the same time.
    const RUNS = 22;
    const wins = { complete: 0, own: 0 };
    for (let run = 0; run < RUNS; run += 1) {
      if (run > 0) await world().reset();
      const w = world();
      const a1 = await seedA1(w);
      const rm = await openFor(w, a1, 'mobile');
      const c = await w.c();
      const cookie = await w.login(c, A1.mobile, P1);
      const sent = await sendCodes(w, c, PERSON_1);
      const change = await selfService(w, c, cookie, 'sms', A1.mobile, OWN_MOBILE);
      const complete = () => postComplete(c, PERSON_1, sent);

      // Each of the 2 is sent first in half of the runs.
      let done: request.Response;
      let own: request.Response;
      if (run === 0) {
        done = await complete();
        own = await change();
      } else if (run === 1) {
        own = await change();
        done = await complete();
      } else if (run % 2 === 0) [done, own] = await Promise.all([complete(), change()]);
      else [own, done] = await Promise.all([change(), complete()]);

      const texts = `run ${String(run)}: ${String(done.status)} ${String(own.status)}`;
      expect(
        [done.status, own.status].filter((s) => s === 204),
        texts,
      ).toHaveLength(1);
      const contact = await contactOf(w, a1.id);
      if (done.status === 204) {
        wins.complete += 1;
        expect([401, 422], texts).toContain(own.status);
        expect(contact).toMatchObject({ mobile: N1, email: A1.email });
        expect(await requestState(w, rm.id)).toEqual(COMPLETED);
      } else {
        wins.own += 1;
        expectInvalid(done);
        expect(contact).toMatchObject({ mobile: OWN_MOBILE, email: A1.email });
        expect(await requestState(w, rm.id)).toEqual(invalid('value_changed'));
      }
      expect(await w.auditEvents(CHANGE)).toHaveLength(1);
    }
    expect(wins.complete).toBeGreaterThan(0);
    expect(wins.own).toBeGreaterThan(0);
  }, 240_000);

  const KINDS = [
    ['mobile', 0],
    ['both', DAY],
  ] as const;
  const BLOCKS = [
    ['a', 'on_hold'],
    ['b', 'linked'],
  ] as const;

  it.each(
    BLOCKS.flatMap(([part, reason]) => KINDS.map((kind) => [part, reason, ...kind] as const)),
  )(
    'TC-R1-105-28 (%s) %s after the codes ends the request at the complete (%s)',
    async (_part, reason, lost, wait) => {
      const w = world();
      const [a1, a2] = await seedBoth(w);
      const made = await openFor(w, a1, lost);
      const c = await w.c();
      at(w, wait);
      const cookie = await w.login(c, A1.mobile, P1);
      const sent = await sendCodes(w, c, PERSON_1);
      if (reason === 'on_hold') await seedApplication(w, a1.id, 'held');
      else await seedLink(w, a1.id, a2.id);
      const { accounts } = await tables(w);

      // The codes and a wrong pair leave the request open (ruling R6).
      at(w, wait + 60);
      expect((await postCodes(c, PERSON_1)).text).toBe(ACC);
      await expectNoNewCodes(w, 2);
      const wrong = await postComplete(c, PERSON_1, {
        mobileCode: wrongOf(sent.mobileCode),
        emailCode: wrongOf(sent.emailCode),
      });
      expectInvalid(wrong);
      expect(await requestState(w, made.id)).toEqual(WAITING);
      expect(await w.auditEvents(INVALIDATE)).toEqual([]);

      const res = await postComplete(c, PERSON_1, sent);
      expectInvalid(res);
      expect(bodyOf(res)).toEqual(bodyOf(wrong));
      await expectInvalidated(w, made.id, reason, res);
      expect((await tables(w)).accounts).toEqual(accounts);
      expect(await w.auditEvents(CHANGE)).toEqual([]);
      expect(await otherJobs(w)).toEqual([]);
      expect((await c.send('get', ACCOUNT, { cookie })).status).toBe(200);

      // The request is over: no later code, also when the hold is released.
      if (reason === 'on_hold') await seedApplication(w, a1.id, 'submitted');
      at(w, wait + 120);
      expect((await postCodes(c, PERSON_1)).text).toBe(ACC);
      await expectNoNewCodes(w, 2);
    },
  );

  it('TC-R1-105-28 (a) another step ends the request before the completion does: the same 422 and no event', async () => {
    const w = world();
    const a1 = await seedA1(w);
    const rm = await openFor(w, a1, 'mobile');
    const c = await w.c();
    const sent = await sendCodes(w, c, PERSON_1);
    await seedApplication(w, a1.id, 'held');
    // The transaction 2 of the completion ends the request. The candidate refuses it just before.
    const { db } = runtimeOf(c);
    const inner = db.transaction.bind(db);
    let count = 0;
    vi.spyOn(db, 'transaction').mockImplementation(() => {
      const builder = inner();
      count += 1;
      if (count !== 2) return builder;
      const execute = builder.execute.bind(builder);
      builder.execute = async (fn) => {
        await withAudit(appDb(w), seedContext(), (trx) =>
          endRequest(trx, { id: rm.id, state: 'refused', now: w.now() }),
        );
        return execute(fn);
      };
      return builder;
    });

    expectInvalid(await postComplete(c, PERSON_1, sent));
    expect(count).toBe(2);
    expect(await requestState(w, rm.id)).toEqual({ state: 'refused', endReason: null });
    expect(await w.auditEvents(INVALIDATE)).toEqual([]);
    expect(await w.auditEvents(CHANGE)).toEqual([]);
  });

  it.each(KINDS)(
    'TC-R1-105-28 (c) a hold that is released before the complete stops nothing (%s)',
    async (lost, wait) => {
      const w = world();
      const a1 = await seedA1(w);
      const made = await openFor(w, a1, lost);
      const c = await w.c();
      at(w, wait);
      const sent = await sendCodes(w, c, PERSON_1);
      await seedApplication(w, a1.id, 'held');
      await seedApplication(w, a1.id, 'submitted');
      expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
      expect(await requestState(w, made.id)).toEqual(COMPLETED);
      expect(await w.auditEvents(INVALIDATE)).toEqual([]);
    },
  );

  const TAKERS: [string, string, (w: AccountWorld, c: ApiApp) => Promise<void>][] = [
    [
      'a',
      'A2 changed the own number to N1',
      async (w, c) => {
        const cookie = await w.login(c, A2.mobile, P2);
        const change = await selfService(w, c, cookie, 'sms', A2.mobile, N1);
        expect((await change()).status).toBe(204);
      },
    ],
    [
      'b',
      'a new candidate registered with E1',
      async (w, c) => {
        const o = await w.o();
        await w.startW();
        await registrationFlow(
          { w, c: sendOf(c), o: sendOf(o), pause: () => Promise.resolve() },
          { name: 'RIYA GHOSH', dateOfBirth: '2001-02-03', mobile: '9876544444', email: E1 },
        );
      },
    ],
  ];

  it.each(TAKERS)(
    'TC-R1-105-29 (%s) %s: the complete changes nothing and ends the request',
    async (_part, _name, takeValue) => {
      const w = world();
      const [a1] = await seedBoth(w);
      const rb = await openFor(w, a1, 'both');
      const c = await w.c();
      at(w, DAY);
      const sent: SentCodes = await sendCodes(w, c, PERSON_1);
      await takeValue(w, c);
      expect(await requestState(w, rb.id)).toEqual(WAITING);
      const { accounts } = await tables(w);
      const changes = await w.auditEvents(CHANGE);

      const wrong = await postComplete(c, PERSON_1, {
        ...sent,
        mobileCode: wrongOf(sent.mobileCode),
      });
      expectInvalid(wrong);
      const res = await postComplete(c, PERSON_1, sent);
      expectInvalid(res);
      expect(bodyOf(res)).toEqual(bodyOf(wrong));
      expect(await contactOf(w, a1.id)).toMatchObject({ mobile: A1.mobile, email: A1.email });
      expect((await tables(w)).accounts).toEqual(accounts);
      await expectInvalidated(w, rb.id, 'value_taken', res);
      expect(await w.auditEvents(CHANGE)).toEqual(changes);
    },
  );

  it('TC-R1-105-29 (c) of 2 requests with the same new number, 1 completes', async () => {
    const w = world();
    const [a1, a2] = await seedBoth(w);
    const one = await openFor(w, a1, 'mobile');
    const two = await openFor(w, a2, 'mobile');
    const c = await w.c();
    const sent1 = await sendCodes(w, c, PERSON_1);
    const sent2 = await sendCodes(w, c, PERSON_2);
    const answers = await Promise.all([
      postComplete(c, PERSON_1, sent1),
      postComplete(c, PERSON_2, sent2),
    ]);
    expect(answers.map((res) => res.status).sort()).toEqual([204, 422]);
    const [winner, loser] = answers[0].status === 204 ? [one, two] : [two, one];
    const refused = answers[0].status === 204 ? answers[1] : answers[0];
    expectInvalid(refused);
    expect(await requestState(w, winner.id)).toEqual(COMPLETED);
    await expectInvalidated(w, loser.id, 'value_taken', refused);
    const { accounts } = await tables(w);
    expect(accounts.filter((row) => row.mobile === N1).map((row) => row.id)).toEqual([
      winner.accountId,
    ]);
    expect(await contactOf(w, loser.accountId)).toMatchObject({
      mobile: loser.oldMobile,
      email: loser.oldEmail,
    });
    expect(await w.auditEvents(CHANGE)).toHaveLength(1);
  });
});
