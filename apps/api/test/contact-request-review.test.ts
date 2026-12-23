// The review of the contact change requests by a super admin (R1-105): the list of all requests, the
// read of 1 request, the cancel of an open request, and the requests in the detail of the helpdesk
// and on the candidate page of the finder.
import { randomUUID } from 'node:crypto';
import type { EndReason, Lost, RequestState } from '@prb/contact-requests';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { seedSummary } from './applications-world.js';
import {
  CANDIDATE_PAGE,
  CANDIDATE_PASSWORD,
  CONTACT_REQUESTS,
  DAY_SECONDS,
  E1,
  KPSI,
  N1,
  PROOF,
  PROOF_KIND,
  REASON,
  T0,
  atSeconds,
  codeOf,
  create,
  createBody,
  iso,
  stateOf,
  useContactAdminWorld,
  type ContactAdminWorld,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import {
  PERSON_1,
  codeJobs,
  contactOf,
  expectInvalid,
  expectNoNewCodes,
  postCodes,
  postComplete,
  sendCodes,
} from './contact-request-world.js';
import { expectError, expectNoSecret, records, type Row } from './staff-world.js';

const world = useContactAdminWorld();

const CENTRAL = 'prb_central';
const CANCEL_REASON = 'Proof is not real';
const REFUSE = '/candidate/v1/account/contact-request/refuse';
const HELPDESK = '/admin/v1/helpdesk/candidates';
const HOUR = 3600;
const LIFE = 259_200;
const N2 = '9876522222';
const VALUES = ['9876500001', 'a1@example.test', N1, E1];

const pathOf = (id: string): string => `${CONTACT_REQUESTS}/${id}`;

interface ListBody {
  items: Record<string, unknown>[];
  nextCursor: string | null;
}

function list(m: StaffApiApp, cookie: string, query = ''): Promise<request.Response> {
  return m.send('get', `${CONTACT_REQUESTS}${query}`, { cookie });
}

async function listOf(m: StaffApiApp, cookie: string, query = ''): Promise<ListBody> {
  const res = await list(m, cookie, query);
  expect(res.status, res.text).toBe(200);
  return res.body as ListBody;
}

function cancel(
  m: StaffApiApp,
  cookie: string,
  id: string,
  body: unknown = { reason: CANCEL_REASON },
): Promise<request.Response> {
  return m.send('post', `${pathOf(id)}/cancel`, { cookie, body });
}

interface RowSeed {
  id?: string;
  accountId: string;
  staffId: string;
  lost: Lost;
  state: RequestState;
  endReason?: EndReason;
  endedBy?: string;
  oldEmail?: string;
  requestedAt: number; // seconds after T0
  warned?: boolean;
}

// The rows as the state functions leave them, written with no trigger (no audit event, no job).
async function seedRows(w: ContactAdminWorld, seeds: readonly RowSeed[]): Promise<string[]> {
  const ids = seeds.map((seed) => seed.id ?? randomUUID());
  await w.pg.guardOff(CENTRAL, async (c) => {
    for (const [i, seed] of seeds.entries()) {
      const { lost, state, requestedAt } = seed;
      const wait = lost === 'both' ? DAY_SECONDS : 0;
      const warned = seed.warned !== false;
      await c.query(
        `insert into public.contact_request (id, account_id, lost, old_mobile, old_email,
           new_mobile, new_email, proof_kind, proof_reference, reason, state, end_reason,
           requested_by, requested_at, warned_at, completable_from, expires_at, ended_at, ended_by,
           end_text)
         values ($1, $2, $3, '9876500001', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
           $16, $17, $18, $19)`,
        [
          ids[i],
          seed.accountId,
          lost,
          seed.oldEmail ?? 'a1@example.test',
          lost === 'email' ? null : N1,
          lost === 'mobile' ? null : E1,
          PROOF_KIND,
          PROOF,
          REASON,
          state,
          seed.endReason ?? null,
          seed.staffId,
          iso(requestedAt),
          warned ? iso(requestedAt) : null,
          warned ? iso(requestedAt + wait) : null,
          iso(requestedAt + LIFE),
          state === 'waiting' ? null : iso(requestedAt + 1),
          state === 'cancelled' ? (seed.endedBy ?? null) : null,
          state === 'cancelled' ? CANCEL_REASON : null,
        ],
      );
    }
  });
  return ids;
}

// The audit rows that fn writes.
async function eventsAfter(w: ContactAdminWorld, fn: () => Promise<void>): Promise<Row[]> {
  const before = (await w.auditEvents()).length;
  await fn();
  return (await w.auditEvents()).slice(before);
}

const ENDS: readonly { state: RequestState; endReason?: EndReason }[] = [
  { state: 'completed' },
  { state: 'cancelled' },
  { state: 'refused' },
  { state: 'expired' },
  { state: 'invalid', endReason: 'replaced' },
  { state: 'invalid', endReason: 'value_changed' },
  { state: 'invalid', endReason: 'value_taken' },
  { state: 'invalid', endReason: 'on_hold' },
  { state: 'invalid', endReason: 'linked' },
  { state: 'invalid', endReason: 'notice_failed' },
];
const KINDS: readonly Lost[] = ['both', 'mobile', 'email'];

describe('the list of the contact change requests', () => {
  it('TC-R1-105-50 the list has all 51 requests newest first, and the read shows the proof', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    const a3 = await w.candidate('A3');
    const a4 = await w.candidate('A4');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'SA1');
    const staff = [await w.staff('PA1'), await w.staff('PA2'), seeded];
    const staffOf = (i: number) => {
      const found = staff[i % staff.length];
      if (found === undefined) throw new Error('no staff');
      return found;
    };
    // 3 open rows, 46 ended rows, and 2 rows of the same old time that ended by time only.
    const [first = '', last = ''] = [randomUUID(), randomUUID()].sort();
    const row = (i: number, accountId: string, more: Partial<RowSeed>): RowSeed => ({
      accountId,
      staffId: staffOf(i).account.id,
      lost: KINDS[i % KINDS.length] ?? 'both',
      state: 'waiting',
      endedBy: seeded.account.id,
      requestedAt: -60 * i,
      ...more,
    });
    const seeds: RowSeed[] = [
      row(0, a1.id, {}),
      row(1, a2.id, {}),
      row(2, a4.id, { oldEmail: '', warned: false }),
      ...Array.from({ length: 46 }, (_, i) =>
        row(i + 3, a1.id, ENDS[i % ENDS.length] ?? { state: 'completed' }),
      ),
      row(49, a3.id, { id: first, requestedAt: -80 * HOUR }),
      row(50, a2.id, { id: last, requestedAt: -80 * HOUR, state: 'completed' }),
    ];
    expect(seeds).toHaveLength(51);
    // The rows go in with another order than the order of the list.
    const reversed = await seedRows(w, [...seeds].reverse());
    const ids = [...reversed].reverse();

    let page1: ListBody = { items: [], nextCursor: null };
    let page2 = page1;
    let open = page1;
    const events = await eventsAfter(w, async () => {
      page1 = await listOf(m, cookie);
      page2 = await listOf(m, cookie, `?cursor=${page1.nextCursor ?? ''}`);
      open = await listOf(m, cookie, '?state=open');
    });
    expect(page1.items).toHaveLength(50);
    expect(page2.items).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();
    const items = [...page1.items, ...page2.items];
    expect(items.map((item) => item.id)).toEqual(ids);
    expect(open.items.map((item) => item.id)).toEqual(ids.slice(0, 3));
    expect(open.nextCursor).toBeNull();

    // Each item: the kind, the state, the reason, the staff name and the times.
    const registration = new Map(
      [a1, a2, a3, a4].map((account) => [account.id, account.registrationNo]),
    );
    items.forEach((item, i) => {
      const seed = seeds[i];
      if (seed === undefined) throw new Error('no seed');
      const { lost, requestedAt } = seed;
      const wait = lost === 'both' ? DAY_SECONDS : 0;
      expect(item, String(i)).toStrictEqual({
        id: ids[i],
        candidateId: seed.accountId,
        registrationNo: registration.get(seed.accountId),
        lost,
        bothLost: lost === 'both',
        state: i === 49 ? 'expired' : seed.state,
        endReason: seed.endReason ?? null,
        requestedByName: staffOf(i).account.name,
        requestedAt: iso(requestedAt),
        completableFrom: seed.warned === false ? null : iso(requestedAt + wait),
        expiresAt: iso(requestedAt + LIFE),
        endedAt: seed.state === 'waiting' ? null : iso(requestedAt + 1),
        oldMobile: '98XXXXX001',
        oldEmail: seed.oldEmail === '' ? '' : 'a1***@example.test',
        newMobile: lost === 'email' ? null : '98XXXXX111',
        newEmail: lost === 'mobile' ? null : 'ne***@example.test',
      });
    });
    const text = JSON.stringify([page1, page2, open]);
    expectNoSecret(text, [...VALUES, PROOF, REASON, CANCEL_REASON]);
    expect(events.map((event) => [event.action, event.new_value])).toEqual([
      ['contact_request.list', { count: 50, open: false }],
      ['contact_request.list', { count: 1, open: false }],
      ['contact_request.list', { count: 3, open: true }],
    ]);
    expect(events[0]).toMatchObject({
      object_type: 'contact_request',
      object_id: null,
      actor_id: seeded.account.id,
      actor_role: 'super_admin',
    });

    // 1 request, also with an ID in capital letters: the proof and the reason.
    const cancelled = seeds.findIndex((seed) => seed.state === 'cancelled');
    const reads = await eventsAfter(w, async () => {
      const read = await m.send('get', pathOf(ids[0] ?? ''), { cookie });
      expect(read.status, read.text).toBe(200);
      expect(read.body).toStrictEqual({
        ...items[0],
        proofKind: PROOF_KIND,
        proofReference: PROOF,
        reason: REASON,
        endText: null,
        endedByName: null,
      });
      expectNoSecret(read.text, VALUES);
      const other = await m.send('get', pathOf((ids[cancelled] ?? '').toUpperCase()), { cookie });
      expect(other.body).toStrictEqual({
        ...items[cancelled],
        proofKind: PROOF_KIND,
        proofReference: PROOF,
        reason: REASON,
        endText: CANCEL_REASON,
        endedByName: seeded.account.name,
      });
    });
    expect(reads.map((event) => [event.action, event.object_id])).toEqual([
      ['contact_request.read', ids[0]],
      ['contact_request.read', ids[cancelled]],
    ]);
    expectNoSecret(JSON.stringify([events, reads]), [...VALUES, PROOF]);
    expectNoSecret(m.logs.text, [...VALUES, PROOF, REASON]);
  });

  it('TC-R1-105-50 a bad query, a bad cursor and an unknown ID are refused with no event', async () => {
    const w = world();
    const accounts = await w.candidates(51);
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'SA1');
    await w.seedRequests(
      seeded.account.id,
      accounts.map((account) => account.id),
    );
    const { nextCursor } = await listOf(m, cookie, '?state=open');
    const cursor = nextCursor ?? '';
    expect(cursor).not.toBe('');
    expect((await listOf(m, cookie, `?state=open&cursor=${cursor}`)).items).toHaveLength(1);

    const events = await eventsAfter(w, async () => {
      const changed = `${cursor.startsWith('A') ? 'B' : 'A'}${cursor.slice(1)}`;
      for (const query of [
        '?state=waiting',
        '?state=open&state=open',
        '?limit=10',
        '?now=2026-12-28',
        '?cursor=',
        '?cursor=abc',
        `?cursor=${cursor}`, // the cursor of the other list
        `?state=open&cursor=${changed}`,
      ]) {
        expectError(await list(m, cookie, query), 400, 'bad_request');
      }
      expectError(await m.send('get', pathOf('abc'), { cookie }), 400, 'bad_request');
      const [row] = await w.requests();
      const id = String(row?.id);
      expectError(await m.send('get', `${pathOf(id)}?x=1`, { cookie }), 400, 'bad_request');
      const unknown = await m.send('get', pathOf(randomUUID()), { cookie });
      expectError(unknown, 404, 'request_not_found');
    });
    expect(events).toEqual([]);
  });

  it('TC-R1-105-36 a request with no completion is expired at the end of its life (list)', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const sa1 = await w.staff('SA1');
    expect((await create(m, pa1.cookie, createBody(a1.id, 'mobile'))).status).toBe(201);

    atSeconds(w, LIFE - 0.001);
    const cookie = await w.again(m, sa1);
    expect((await listOf(m, cookie)).items.map((item) => item.state)).toEqual(['waiting']);
    expect((await listOf(m, cookie, '?state=open')).items).toHaveLength(1);

    atSeconds(w, LIFE);
    const { items } = await listOf(m, cookie);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ state: 'expired', endReason: null, expiresAt: iso(LIFE) });
    expect((await listOf(m, cookie, '?state=open')).items).toEqual([]);
    // No job ran: the stored state did not change.
    expect((await w.requests()).map((row) => row.state)).toEqual(['waiting']);
  });
});

describe('the cancel of a contact change request', () => {
  it.each([
    ['RB in its wait', 'both'],
    ['RM with codes sent', 'mobile'],
  ] as const)(
    'TC-R1-105-51 (%s) a cancel needs a reason, and then nothing completes',
    async (_name, lost) => {
      const w = world();
      const a1 = await w.candidate('A1');
      const m = await w.admin();
      const c = await w.c();
      const pa1 = await w.signedIn(m, 'PA1');
      const { seeded, cookie } = await w.signedIn(m, 'SA1');
      const made = await create(m, pa1.cookie, createBody(a1.id, lost));
      expect(made.status, made.text).toBe(201);
      const { id } = made.body as { id: string };
      const pair =
        lost === 'mobile'
          ? await sendCodes(w, c, PERSON_1)
          : { mobileCode: '482913', emailCode: '482913' };
      const codes = (await codeJobs(w)).length;

      const before = await stateOf(w);
      for (const body of [
        { reason: '' },
        { reason: ' \n ' },
        { reason: 'x'.repeat(1001) },
        { reason: 'a\0b' },
        { reason: 7 },
        { reason: CANCEL_REASON, state: 'completed' },
        {},
        [],
      ]) {
        expectError(await cancel(m, cookie, id, body), 400, 'bad_request');
      }
      expectError(await cancel(m, cookie, 'abc'), 400, 'bad_request');
      expectError(await cancel(m, cookie, randomUUID()), 404, 'request_not_found');
      expect(await stateOf(w)).toEqual(before);

      const done = await cancel(m, cookie, id, { reason: ` ${CANCEL_REASON} ` });
      expect(done.status, done.text).toBe(204);
      expect(done.text).toBe('');
      const [row] = await w.requests();
      expect(row).toMatchObject({
        id,
        state: 'cancelled',
        end_reason: null,
        ended_by: seeded.account.id,
        ended_at: new Date(T0),
        end_text: CANCEL_REASON,
      });
      const events = await w.auditEvents('contact_request.cancel');
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        object_type: 'contact_request',
        object_id: id,
        actor_id: seeded.account.id,
        reason: CANCEL_REASON,
      });
      // Ruling R7: no message.
      expect(await w.jobPayloads()).toEqual(before.jobs);
      const lines = records(m).filter((line) => line.event === 'contact_request_cancelled');
      expect(lines).toEqual([
        expect.objectContaining({ contactRequestId: id, staffId: seeded.account.id }),
      ]);
      expectNoSecret(m.logs.text, [...VALUES, PROOF, REASON, CANCEL_REASON]);

      // After the cooldown of the codes, and after the end of the wait.
      for (const seconds of [120, DAY_SECONDS]) {
        atSeconds(w, seconds);
        expect((await postCodes(c, PERSON_1)).status).toBe(202);
        await expectNoNewCodes(w, codes);
        expectInvalid(await postComplete(c, PERSON_1, pair));
      }
      expect((await w.requests())[0]).toEqual(row);
      expect(await contactOf(w, a1.id)).toMatchObject({
        mobile: '9876500001',
        email: 'a1@example.test',
      });
    },
  );

  it('TC-R1-105-52 an ended request does not change, and of 2 cancels 1 wins', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'SA1');
    const staffId = seeded.account.id;
    const common = { staffId, endedBy: staffId, lost: 'mobile' as const };
    const ended = await seedRows(w, [
      ...ENDS.map((end, i) => ({ ...common, ...end, accountId: a1.id, requestedAt: -i - 1 })),
      // Ended by time only, exactly now.
      { ...common, state: 'waiting' as const, accountId: a2.id, requestedAt: -LIFE },
    ]);
    const before = await stateOf(w);
    for (const id of ended) {
      expectError(await cancel(m, cookie, id), 409, 'request_not_open');
    }
    expect(await stateOf(w)).toEqual(before);

    const [open = ''] = await seedRows(w, [
      { ...common, state: 'waiting', accountId: a1.id, requestedAt: 0 },
    ]);
    const answers = await Promise.all([
      cancel(m, cookie, open, { reason: 'First' }),
      cancel(m, cookie, open, { reason: 'Second' }),
    ]);
    expect(answers.map((res) => res.status).sort()).toEqual([204, 409]);
    const won = answers[0].status === 204 ? 'First' : 'Second';
    const lost = answers.find((res) => res.status === 409);
    if (lost === undefined) throw new Error('no loser');
    expectError(lost, 409, 'request_not_open');
    expect((await w.requests()).find((row) => row.id === open)).toMatchObject({
      state: 'cancelled',
      end_text: won,
    });
    const events = await w.auditEvents('contact_request.cancel');
    expect(events.map((event) => [event.object_id, event.reason])).toEqual([[open, won]]);
  });
});

describe('the requests of 1 candidate', () => {
  it('TC-R1-105-53 the helpdesk and the finder show the requests, with no proof and no new value', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    await seedSummary(w, [
      {
        driveCode: KPSI,
        applicationId: 1,
        candidateId: a1.id,
        applicationNo: 'KS26000001',
        state: 'submitted',
        paymentState: 'not_required',
        changedAt: iso(-HOUR),
      },
    ]);
    const m = await w.admin();
    const c = await w.c();
    const pa1 = await w.signedIn(m, 'PA1');
    const sa1 = await w.signedIn(m, 'SA1');
    const pu1 = await w.signedIn(m, 'PU1');
    expect((await create(m, pa1.cookie, createBody(a1.id, 'mobile'))).status).toBe(201);
    const pair = await sendCodes(w, c, PERSON_1);
    expect((await postComplete(c, PERSON_1, pair)).status).toBe(204);
    atSeconds(w, 60);
    const second = await create(m, sa1.cookie, createBody(a1.id, 'both', { newMobile: N2 }));
    expect(second.status, second.text).toBe(201);
    const [completed, waiting] = await w.requests();

    const expected = [
      {
        id: waiting?.id,
        lost: 'both',
        state: 'waiting',
        endReason: null,
        requestedAt: iso(60),
        completableFrom: iso(60 + DAY_SECONDS),
        expiresAt: iso(60 + LIFE),
        endedAt: null,
        requestedByName: sa1.seeded.account.name,
      },
      {
        id: completed?.id,
        lost: 'mobile',
        state: 'completed',
        endReason: null,
        requestedAt: iso(0),
        completableFrom: iso(0),
        expiresAt: iso(LIFE),
        endedAt: iso(0),
        requestedByName: pa1.seeded.account.name,
      },
    ];
    for (const { cookie } of [sa1, pu1]) {
      const res = await m.send('get', `${HELPDESK}/${a1.id}`, { cookie });
      expect(res.status, res.text).toBe(200);
      expect((res.body as { contactRequests: unknown }).contactRequests).toStrictEqual(expected);
      expectNoSecret(res.text, [PROOF, REASON, N2, E1]);
    }
    const page = await m.send('get', `${CANDIDATE_PAGE}/${a1.id}`, { cookie: pa1.cookie });
    expect(page.status).toBe(200);
    expect((page.body as { requests: unknown }).requests).toStrictEqual(expected);
    expectNoSecret(page.text, [PROOF, REASON, N2, E1, '98XXXXX222', 'ne***@example.test']);
    expect(codeOf(await m.send('get', `${HELPDESK}/${a1.id}`, { cookie: pa1.cookie }))).toEqual([
      403,
      'forbidden',
    ]);
  });

  it('TC-R1-105-55 a refused request shows in the list and in the history of the next create', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const c = await w.c();
    const pa1 = await w.signedIn(m, 'PA1');
    const sa1 = await w.signedIn(m, 'SA1');
    const body = createBody(a1.id, 'both');
    expect((await create(m, pa1.cookie, body)).status).toBe(201);
    const candidate = await w.login(c, '9876500001', CANDIDATE_PASSWORD);
    expect((await c.send('post', REFUSE, { cookie: candidate })).status).toBe(204);
    const { items } = await listOf(m, sa1.cookie);
    expect(items.map((item) => [item.state, item.bothLost])).toEqual([['refused', true]]);

    atSeconds(w, 60);
    const bad = await create(m, pa1.cookie, { ...body, previousRefused: true });
    expectError(bad, 400, 'bad_request');
    const warnings = async () =>
      (await w.jobPayloads()).filter((job) => job.purpose === 'contact_request_warning');
    const old = await warnings();
    expect(old).toHaveLength(3);
    const again = await create(m, pa1.cookie, body);
    expect(again.status, again.text).toBe(201);
    expect(again.body).toMatchObject({
      state: 'waiting',
      completableFrom: iso(60 + DAY_SECONDS),
      expiresAt: iso(60 + LIFE),
    });
    expect((await warnings()).length - old.length).toBe(3);
    const page = await m.send('get', `${CANDIDATE_PAGE}/${a1.id}`, { cookie: pa1.cookie });
    const { requests } = page.body as { requests: { state: string }[] };
    expect(requests.map((item) => item.state)).toEqual(['waiting', 'refused']);
  });
});
