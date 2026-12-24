// The store of the contact requests (R1-105), as prb_app: the 4 state functions of the migration
// 0031_contact_request.sql with their error names, and the reads. Each write runs in withAudit.
import { randomUUID } from 'node:crypto';
import { withAudit } from '@prb/audit';
import { rejection } from '@prb/test-world';
import type { Transaction } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CONTACT_REQUEST_OBJECT_TYPE,
  ContactRequestError,
  completeRequest,
  countOpenOf,
  endRequest,
  findRequest,
  findWaitingOf,
  listRequests,
  markWarned,
  openRequest,
  requestsOf,
  type ContactRequest,
  type ContactRequestErrorCode,
} from '../src/index.js';
import { A1, A2, DAY_MS, E1, N1, PROOF, REASON, SECRETS, T0, at } from './support/samples.js';
import {
  SYSTEM_CONTEXT,
  asAdmin,
  resetContactWorld,
  seedCandidate,
  seedStaff,
  startContactWorld,
  type ContactWorld,
} from './support/world.js';

type OpenInput = Parameters<typeof openRequest>[1];
type EndInput = Parameters<typeof endRequest>[1];

let world: ContactWorld;
let a1: string;
let a2: string;
let staff: string;

beforeAll(async () => {
  world = await startContactWorld();
});

beforeEach(async () => {
  await resetContactWorld(world);
  a1 = await seedCandidate(world, A1);
  a2 = await seedCandidate(world, A2);
  staff = await seedStaff(world, 'pa1@prb.example.test');
});

afterAll(async () => {
  await world.pg.stop();
});

function audited<T>(run: (trx: Transaction<unknown>) => Promise<T>): Promise<T> {
  return withAudit(world.db, SYSTEM_CONTEXT, run);
}

// RB of the test-case file for A1, with the changes of the test.
function open(change: Partial<OpenInput> = {}): Promise<ContactRequest> {
  return audited((trx) =>
    openRequest(trx, {
      id: randomUUID(),
      accountId: a1,
      lost: 'both',
      newMobile: N1,
      newEmail: E1,
      proofKind: 'madhyamik_admit',
      proofReference: PROOF,
      reason: REASON,
      requestedBy: staff,
      dailyLimit: 10,
      now: T0,
      ...change,
    }),
  );
}

// RM of the test-case file: no key newEmail.
function openMobile(accountId: string, now: Date = T0): Promise<ContactRequest> {
  return audited((trx) =>
    openRequest(trx, {
      id: randomUUID(),
      accountId,
      lost: 'mobile',
      newMobile: N1,
      proofKind: 'madhyamik_admit',
      proofReference: PROOF,
      reason: REASON,
      requestedBy: staff,
      dailyLimit: 10,
      now,
    }),
  );
}

const warn = (id: string, now: Date = T0): Promise<ContactRequest> =>
  audited((trx) => markWarned(trx, id, now));
const complete = (id: string, now: Date): Promise<ContactRequest> =>
  audited((trx) => completeRequest(trx, id, now));
const end = (input: EndInput): Promise<void> => audited((trx) => endRequest(trx, input));

// The call fails with the code, and no text of the error has a value of the request.
async function fails(call: Promise<unknown>, code: ContactRequestErrorCode): Promise<void> {
  const error = await rejection(call);
  expect(error, code).toBeInstanceOf(ContactRequestError);
  expect(error).toMatchObject({
    name: 'ContactRequestError',
    code,
    message: `contact_request_${code}`,
  });
  expect((error as Error).cause).toBeUndefined();
  const text = `${String(error)} ${JSON.stringify(error)}`;
  for (const secret of [...SECRETS, REASON]) expect(text).not.toContain(secret);
}

describe('the store of the contact requests', () => {
  it('R1-105 store: openRequest, markWarned and completeRequest give the row', async () => {
    expect(CONTACT_REQUEST_OBJECT_TYPE).toBe('contact_request');
    const id = randomUUID();
    const opened = await open({ id });
    expect(opened).toStrictEqual({
      id,
      accountId: a1,
      lost: 'both',
      oldMobile: A1.mobile,
      oldEmail: A1.email,
      newMobile: N1,
      newEmail: E1,
      proofKind: 'madhyamik_admit',
      proofReference: PROOF,
      reason: REASON,
      state: 'waiting',
      endReason: null,
      requestedBy: staff,
      requestedAt: T0,
      warnedAt: null,
      completableFrom: null,
      expiresAt: at(3 * DAY_MS),
      endedAt: null,
      endedBy: null,
      endText: null,
    });
    const warned = { ...opened, warnedAt: at(1000), completableFrom: at(DAY_MS + 1000) };
    expect(await warn(id, at(1000))).toStrictEqual(warned);
    expect(await findRequest(world.db, id)).toStrictEqual(warned);
    const done = { ...warned, state: 'completed', endedAt: at(DAY_MS + 1000) };
    expect(await complete(id, at(DAY_MS + 1000))).toStrictEqual(done);

    expect(await openMobile(a2)).toMatchObject({ lost: 'mobile', newMobile: N1, newEmail: null });
  });

  it('R1-105 store: endRequest writes the state, the reason, the staff member and the text', async () => {
    const first = await open();
    const text = 'Wrong person';
    await end({ id: first.id, state: 'cancelled', endedBy: staff, endText: text, now: at(1) });
    expect(await findRequest(world.db, first.id)).toStrictEqual({
      ...first,
      state: 'cancelled',
      endedAt: at(1),
      endedBy: staff,
      endText: text,
    });
    const second = await open({ now: at(2) });
    await end({ id: second.id, state: 'invalid', endReason: 'on_hold', now: at(3) });
    expect(await findRequest(world.db, second.id)).toMatchObject({
      state: 'invalid',
      endReason: 'on_hold',
      endedBy: null,
      endText: null,
    });
    const third = await open({ now: at(4) });
    await end({ id: third.id, state: 'refused', now: at(5) });
    const fourth = await open({ now: at(6) });
    await end({ id: fourth.id, state: 'expired', now: at(3 * DAY_MS + 6) });
    expect((await requestsOf(world.db, a1)).map((r) => r.state)).toStrictEqual([
      'expired',
      'refused',
      'invalid',
      'cancelled',
    ]);
  });

  it('R1-105 store: replaces ends the open request as replaced', async () => {
    const first = await open();
    const second = await open({ replaces: first.id, now: at(1) });
    expect(await findRequest(world.db, first.id)).toMatchObject({
      state: 'invalid',
      endReason: 'replaced',
      endedBy: staff,
    });
    expect((await findWaitingOf(world.db, a1))?.id).toBe(second.id);
  });

  it('R1-105 store: openRequest maps each error name of the function', async () => {
    const disabled = await seedStaff(world, 'pa2@prb.example.test', 'disabled');
    await fails(open({ newMobile: A1.mobile }), 'bad_input');
    await fails(open({ newMobile: '5999999999' }), 'bad_input');
    await fails(open({ requestedBy: disabled }), 'staff_not_found');
    await fails(open({ accountId: randomUUID() }), 'candidate_not_found');
    await fails(open({ replaces: randomUUID() }), 'not_open');
    await open();
    await fails(open(), 'open');
    await fails(open({ accountId: a2, dailyLimit: 1 }), 'daily_limit');
    await asAdmin(world, (admin) =>
      admin.query("update candidate_account set email = '' where id = $1", [a2]),
    );
    await fails(openMobile(a2), 'email_required');
    expect(await requestsOf(world.db, a2)).toStrictEqual([]);
  });

  it('R1-105 store: markWarned, completeRequest and endRequest map each error name', async () => {
    const { id } = await open();
    await fails(warn(randomUUID()), 'not_open');
    await fails(complete(randomUUID(), T0), 'not_open');
    await fails(complete(id, at(DAY_MS)), 'not_warned');
    await warn(id);
    await fails(warn(id), 'not_open');
    await fails(complete(id, at(DAY_MS - 1)), 'too_early');
    await fails(complete(id, at(3 * DAY_MS)), 'expired');
    await fails(end({ id, state: 'expired', now: T0 }), 'bad_input');
    await fails(end({ id, state: 'cancelled', endText: 'x', now: T0 }), 'staff_not_found');
    await fails(end({ id, state: 'refused', now: at(3 * DAY_MS) }), 'not_open');

    // The trigger of the account ends the request at a change: the function sees another old value
    // only when the trigger is off.
    await asAdmin(world, async (admin) => {
      await admin.query(
        'alter table candidate_account disable trigger contact_request_account_changed',
      );
      await admin.query('update candidate_account set mobile = $2 where id = $1', [
        a1,
        '9876500009',
      ]);
      await admin.query(
        'alter table candidate_account enable trigger contact_request_account_changed',
      );
    });
    await fails(complete(id, at(DAY_MS)), 'value_changed');
    expect((await findRequest(world.db, id))?.state).toBe('waiting');
  });

  it('R1-105 store: another database error is given as it is', async () => {
    const error = await rejection(warn('abc'));
    expect(error).not.toBeInstanceOf(ContactRequestError);
    expect(error).toMatchObject({ code: '22P02' });
  });

  it('R1-105 store: the reads of 1 account', async () => {
    expect(await findRequest(world.db, randomUUID())).toBeUndefined();
    expect(await findRequest(world.db, 'abc')).toBeUndefined();
    expect(await findWaitingOf(world.db, a1)).toBeUndefined();
    expect(await findWaitingOf(world.db, 'abc')).toBeUndefined();
    expect(await requestsOf(world.db, a1)).toStrictEqual([]);
    expect(await requestsOf(world.db, 'abc')).toStrictEqual([]);

    const first = await open();
    const other = await openMobile(a2);
    expect(await findWaitingOf(world.db, a1)).toStrictEqual(first);
    await end({ id: first.id, state: 'refused', now: at(1) });
    expect(await findWaitingOf(world.db, a1)).toBeUndefined();
    const second = await open({ now: at(2) });
    expect((await requestsOf(world.db, a1)).map((r) => r.id)).toStrictEqual([second.id, first.id]);
    expect(await requestsOf(world.db, a2)).toStrictEqual([other]);
  });

  it('TC-R1-115-22 (store) countOpenOf counts the open requests of 1 staff member', async () => {
    const other = await seedStaff(world, 'pa2@prb.example.test');
    const none = await seedStaff(world, 'pu1@prb.example.test');
    const accounts: string[] = [];
    for (let i = 3; i <= 6; i += 1) {
      const mobile = `987650000${String(i)}`;
      accounts.push(await seedCandidate(world, { mobile, email: `a${String(i)}@example.test` }));
    }
    const now = at(3 * DAY_MS);
    // It ended by time at now, and its stored state is still waiting.
    const old = await openMobile(a1);
    expect(old.expiresAt).toStrictEqual(now);
    for (const accountId of accounts.slice(0, 3)) await openMobile(accountId, now);
    const cancelled = await openMobile(accounts[3] ?? '', now);
    await end({ id: cancelled.id, state: 'cancelled', endedBy: staff, endText: REASON, now });
    await open({ accountId: a2, requestedBy: other, now });

    expect(await countOpenOf(world.db, staff, now)).toBe(3);
    expect(await countOpenOf(world.db, staff, new Date(now.getTime() - 1))).toBe(4);
    expect(await countOpenOf(world.db, other, now)).toBe(1);
    expect(await countOpenOf(world.db, none, now)).toBe(0);
    expect(await countOpenOf(world.db, 'abc', now)).toBe(0);
  });

  it('R1-105 store: listRequests gives pages, newest first, and the open filter uses the time', async () => {
    const a3 = await seedCandidate(world, { mobile: '9876500003', email: 'a3@example.test' });
    const first = await openMobile(a1);
    // 2 requests at the same time: the order is the ID.
    const same = [await openMobile(a2, at(1)), await openMobile(a3, at(1))].map((r) => r.id).sort();
    await end({ id: same[1] ?? '', state: 'refused', now: at(2) });
    const expected = [...same, first.id];
    const ids = async (filter: Parameters<typeof listRequests>[1]): Promise<string[]> =>
      (await listRequests(world.db, filter)).map((r) => r.id);

    expect(await ids({ now: at(2), limit: 10 })).toStrictEqual(expected);
    const seen: string[] = [];
    let after: { requestedAt: Date; id: string } | undefined;
    for (let page = 0; page < 4; page += 1) {
      const [row] = await listRequests(world.db, {
        now: at(2),
        limit: 1,
        ...(after === undefined ? {} : { after }),
      });
      if (row === undefined) break;
      seen.push(row.id);
      after = { requestedAt: row.requestedAt, id: row.id };
    }
    expect(seen).toStrictEqual(expected);

    expect(await ids({ open: true, now: at(2), limit: 10 })).toStrictEqual([same[0], first.id]);
    expect(await ids({ open: false, now: at(2), limit: 10 })).toStrictEqual([same[1]]);
    // The first request ends by time: it is not open, and its stored state is waiting.
    expect(await ids({ open: true, now: at(3 * DAY_MS), limit: 10 })).toStrictEqual([same[0]]);
    expect(await ids({ open: false, now: at(3 * DAY_MS), limit: 10 })).toStrictEqual([
      same[1],
      first.id,
    ]);
  });
});
