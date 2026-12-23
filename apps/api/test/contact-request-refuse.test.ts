// "This was not me" (R1-105, design 7): the candidate with a session sees the open request of the
// own account and refuses it. The routes take no ID. Then the races of the completion against the
// cancel of a super admin and against the refuse.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  CANDIDATE_PASSWORD,
  CONTACT_REQUESTS,
  DAY_SECONDS,
  T0,
  atSeconds,
  create,
  createBody,
  iso,
  useContactAdminWorld,
  type ContactAdminWorld,
} from './contact-request-admin-world.js';
import {
  A1,
  E1,
  LIFE,
  N1,
  PERSON_1,
  PERSON_2,
  PROOF,
  REASON,
  contactOf,
  expectInvalid,
  expectNoNewCodes,
  openFor,
  postCodes,
  postComplete,
  requestState,
  sendCodes,
} from './contact-request-world.js';
import { ACCOUNT, expectError, expectNoSecret, type ApiApp } from './account-world.js';

const world = useContactAdminWorld();

const OPEN = '/candidate/v1/account/contact-request';
const REFUSE = `${OPEN}/refuse`;
const RUNS = 22;
// Each run is in its own hour: the limits of the account count for 1 hour.
const STEP_SECONDS = 3600;

const read = (c: ApiApp, cookie?: string): Promise<request.Response> =>
  c.send('get', OPEN, cookie === undefined ? {} : { cookie });
const refuse = (c: ApiApp, cookie?: string, body?: unknown): Promise<request.Response> =>
  c.send('post', REFUSE, {
    ...(cookie === undefined ? {} : { cookie }),
    ...(body === undefined ? {} : { body }),
  });

describe('the refuse of a contact change request by the candidate', () => {
  it('TC-R1-105-54 only the candidate of the request sees it and refuses it', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    await w.candidate('A2');
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const made = await create(m, pa1.cookie, createBody(a1.id, 'both'));
    expect(made.status, made.text).toBe(201);
    const c = await w.c();
    const one = await w.login(c, PERSON_1.registrationNo, CANDIDATE_PASSWORD);
    const two = await w.login(c, PERSON_2.registrationNo, CANDIDATE_PASSWORD);

    const rows = await w.requests();
    const counts = await w.auditCounts();
    expectError(await read(c), 401, 'unauthorized');
    expectError(await refuse(c), 401, 'unauthorized');
    expectError(await refuse(c, two), 409, 'request_not_open');
    // The route takes no ID and no other key.
    expectError(await refuse(c, two, { id: rows[0]?.id }), 400, 'bad_request');
    const none = await read(c, two);
    expect(none.status).toBe(200);
    expect(none.body).toStrictEqual({ open: false });
    expect(await w.requests()).toEqual(rows);

    const res = await read(c, one);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      open: true,
      lost: 'both',
      createdAt: iso(0),
      completableFrom: iso(DAY_SECONDS),
      expiresAt: iso(LIFE),
    });
    expect(await w.auditCounts()).toEqual(counts);

    const jobs = await w.jobPayloads();
    atSeconds(w, 60);
    const done = await refuse(c, one);
    expect(done.status, done.text).toBe(204);
    expect(done.text).toBe('');
    expect(done.headers['set-cookie']).toBeUndefined();
    expect((await w.requests())[0]).toMatchObject({
      state: 'refused',
      end_reason: null,
      ended_at: new Date(T0 + 60_000),
      ended_by: null,
      end_text: null,
    });
    const events = await w.auditEvents('contact_request.refuse');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      object_type: 'contact_request',
      object_id: rows[0]?.id,
      actor_id: a1.id,
      actor_role: 'candidate',
    });
    expect(await w.jobPayloads()).toEqual(jobs);
    // The session stays.
    expect((await c.send('get', ACCOUNT, { cookie: one })).status).toBe(200);
    expect((await read(c, one)).body).toStrictEqual({ open: false });
    expectError(await refuse(c, one), 409, 'request_not_open');
    expect(await w.auditEvents('contact_request.refuse')).toHaveLength(1);

    atSeconds(w, DAY_SECONDS);
    expect((await postCodes(c, PERSON_1)).status).toBe(202);
    await expectNoNewCodes(w);
    expectInvalid(await postComplete(c, PERSON_1, { mobileCode: '482913', emailCode: '482913' }));
    expect(await contactOf(w, a1.id)).toMatchObject({ mobile: A1.mobile, email: A1.email });
    expectNoSecret(c.logs.text, [A1.mobile, A1.email, N1, E1, PROOF, REASON]);
  });

  it('TC-R1-105-54 a request that ended by time is not open for the candidate', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const rm = await openFor(w, a1, 'mobile');
    const c = await w.c();
    atSeconds(w, LIFE - 0.001);
    const cookie = await w.login(c, PERSON_1.registrationNo, CANDIDATE_PASSWORD);
    expect((await read(c, cookie)).body).toMatchObject({ open: true, lost: 'mobile' });
    atSeconds(w, LIFE);
    expect((await read(c, cookie)).body).toStrictEqual({ open: false });
    expectError(await refuse(c, cookie), 409, 'request_not_open');
    expect(await w.auditEvents('contact_request.refuse')).toEqual([]);
    expect((await requestState(w, rm.id)).state).toBe('waiting');
  });
});

// 1 run for each hour: RM with right codes, then the completion and the other step at the same
// time. The state of the request, the account and the 2 answers always agree.
async function race(
  w: ContactAdminWorld,
  end: 'cancelled' | 'refused',
  losers: readonly [number, string][],
  other: (c: ApiApp, requestId: string) => Promise<() => Promise<request.Response>>,
): Promise<void> {
  const a1 = await w.candidate('A1');
  const c = await w.c();
  let present = A1.mobile;
  for (let run = 1; run <= RUNS; run += 1) {
    atSeconds(w, run * STEP_SECONDS);
    const newMobile = `98765${String(20_000 + run)}`;
    const made = await openFor(w, a1, 'mobile', { newMobile });
    const pair = await sendCodes(w, c, PERSON_1);
    const send = await other(c, made.id);
    // Runs 1 and 2 send the 2 one after the other, so that each side wins at least 1 time.
    let complete: request.Response;
    let ended: request.Response;
    if (run === 1) {
      complete = await postComplete(c, PERSON_1, pair);
      ended = await send();
    } else if (run === 2) {
      ended = await send();
      complete = await postComplete(c, PERSON_1, pair);
    } else [complete, ended] = await Promise.all([postComplete(c, PERSON_1, pair), send()]);
    const label = `run ${String(run)}: ${complete.text} ${ended.text}`;
    const { state } = await requestState(w, made.id);
    if (complete.status === 204) {
      expect(losers, label).toContainEqual([
        ended.status,
        (ended.body as { error?: string }).error,
      ]);
      expect(state, label).toBe('completed');
      present = newMobile;
    } else {
      expectInvalid(complete);
      expect(ended.status, label).toBe(204);
      expect(state, label).toBe(end);
    }
    expect((await contactOf(w, a1.id)).mobile, label).toBe(present);
  }
  const changes = await w.auditEvents('account.contact_change');
  const ends = await w.auditEvents(
    end === 'cancelled' ? 'contact_request.cancel' : 'contact_request.refuse',
  );
  expect(changes.length + ends.length).toBe(RUNS);
  expect(changes.length).toBeGreaterThan(0);
  expect(ends.length).toBeGreaterThan(0);
}

describe('the races of the completion against the end of the request', () => {
  it('TC-R1-105-56 the completion against the cancel: exactly 1 wins', async () => {
    const w = world();
    const m = await w.admin();
    const sa1 = await w.staff('SA1');
    await race(w, 'cancelled', [[409, 'request_not_open']], async (_c, id) => {
      const cookie = await w.again(m, sa1);
      return () =>
        m.send('post', `${CONTACT_REQUESTS}/${id}/cancel`, {
          cookie,
          body: { reason: 'Proof is not real' },
        });
    });
  });

  it('TC-R1-105-56 the completion against "This was not me": exactly 1 wins', async () => {
    const w = world();
    // The completion ends the session of the candidate, so the refuse can also give 401.
    const losers: [number, string][] = [
      [409, 'request_not_open'],
      [401, 'unauthorized'],
    ];
    await race(w, 'refused', losers, async (c) => {
      const cookie = await w.login(c, PERSON_1.registrationNo, CANDIDATE_PASSWORD);
      return () => refuse(c, cookie);
    });
  });
});
