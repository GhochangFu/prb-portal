// The disable of a staff account at the same time as a step of its contact change requests (R1-115,
// rule 3 of the brief), with the real admin and candidate groups. A hook stops 1 step at a known
// place: no test uses a fixed sleep. The races of the functions are in packages/db.
import type { EnqueueInput, Notifier } from '@prb/notify';
import pg from 'pg';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { sessionKeys } from './account-world.js';
import {
  CANDIDATE_PASSWORD,
  CONTACT_REQUESTS,
  atSeconds,
  codeOf,
  create,
  createBody,
  setStaffStatus,
  useContactAdminWorld,
  type ContactAdminWorld,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import {
  A1,
  PERSON_1,
  contactOf,
  expectInvalid,
  expectNoNewCodes,
  openFor,
  postCodes,
  postComplete,
  requestState,
  sendCodes,
} from './contact-request-world.js';
import { eventsOf, expectError } from './staff-world.js';

const world = useContactAdminWorld();

const TD = 3600;
const LIMIT_MS = 5000;
const RUNS = 20;
const STAFF_DISABLED = { state: 'invalid', endReason: 'staff_disabled' };
const WRONG = { mobileCode: '000000', emailCode: '000000' };

interface Gate {
  reached: Promise<void>; // the step is at the gate
  pass(): Promise<void>; // the step: says that it is here, and waits for open()
  open(): void;
}

function gate(): Gate {
  let here: () => void = () => undefined;
  let open: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => {
    here = resolve;
  });
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    reached,
    pass() {
      here();
      return opened;
    },
    open: () => {
      open();
    },
  };
}

// Holds the insert of the audit event with the action: the last statement of its transaction.
function holdAuditEvent(action: string): Gate {
  const hold = gate();
  const prototype = pg.Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
  const query = prototype.query;
  const spy = vi.spyOn(prototype, 'query').mockImplementation(function (
    this: unknown,
    ...args: unknown[]
  ) {
    const [first, second] = args;
    const text = typeof first === 'string' ? first : (first as { text: string }).text;
    const values = Array.isArray(second) ? second : (first as { values?: unknown[] }).values;
    if (/insert into\s+(?:public\.)?"?audit_event/i.test(text) && values?.includes(action)) {
      return hold.pass().then(() => query.apply(this, args));
    }
    return query.apply(this, args);
  });
  onTestFinished(() => {
    hold.open();
    spy.mockRestore();
  });
  return hold;
}

// 1 connection of the central database waits for a lock.
async function lockWait(w: ContactAdminWorld): Promise<void> {
  await vi.waitFor(
    async () => {
      const waits = await w.central(
        async (c) =>
          (
            await c.query<{ n: number }>(
              "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
            )
          ).rows[0]?.n,
      );
      expect(waits).toBe(1);
    },
    { timeout: LIMIT_MS, interval: 20 },
  );
}

async function deadlocks(w: ContactAdminWorld): Promise<string | undefined> {
  return w.central(
    async (c) =>
      (
        await c.query<{ deadlocks: string }>(
          'select deadlocks::text from pg_stat_database where datname = current_database()',
        )
      ).rows[0]?.deadlocks,
  );
}

// Holds the next check of the recent second factor: after the guard of the session, and before the
// first transaction of the step.
function holdFactorCheck(m: StaffApiApp): Gate {
  const hold = gate();
  const { recentFactor } = m.runtime();
  const isRecent = recentFactor.isRecent.bind(recentFactor);
  vi.spyOn(recentFactor, 'isRecent').mockImplementationOnce(async (token) => {
    await hold.pass();
    return isRecent(token);
  });
  onTestFinished(() => {
    hold.open();
  });
  return hold;
}

describe('the disable of a staff account against the steps of its requests', () => {
  it('TC-R1-115-10 a complete that waits for the disable changes no contact value', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const pa1 = await w.staff('PA1');
    const rm = await openFor(w, a1, 'mobile', { staffId: pa1.account.id });
    const c = await w.c();
    atSeconds(w, TD);
    await w.login(c, PERSON_1.registrationNo, CANDIDATE_PASSWORD);
    const codes = await sendCodes(w, c, PERSON_1);
    const sa1 = await w.signedIn(m, 'SA1');
    const sessions = await sessionKeys(w);
    expect(sessions.length).toBeGreaterThan(0);

    const hold = holdAuditEvent('staff.disable');
    const disable = setStaffStatus(m, sa1.cookie, pa1.account.id, 'disable').then((res) => res);
    await hold.reached;
    const complete = postComplete(c, PERSON_1, codes).then((res) => res);
    const start = Date.now();
    try {
      await lockWait(w);
    } finally {
      hold.open();
    }
    const [disabled, completed] = await Promise.all([disable, complete]);
    expect(Date.now() - start).toBeLessThan(2 * LIMIT_MS);

    expect(disabled.status, disabled.text).toBe(200);
    expectInvalid(completed);
    expect(await requestState(w, rm.id)).toEqual(STAFF_DISABLED);
    expect((await contactOf(w, a1.id)).mobile).toBe(A1.mobile);
    expect(await sessionKeys(w)).toEqual(sessions);
    expect(await w.auditEvents('account.contact_change')).toEqual([]);
  });

  it.each([
    { run: 'the warnings are in the queue', fails: false },
    { run: 'the queue refuses the last warning', fails: true },
  ])('TC-R1-115-15 a disable between the 2 transactions of the create: $run', async ({ fails }) => {
    const w = world();
    const a1 = await w.candidate('A1');
    const hold = gate();
    let count = 0;
    const notifier = (inner: Notifier): Notifier => ({
      async enqueue(input: EnqueueInput) {
        count += 1;
        // The second warning is the last one.
        if (count !== 2) return inner.enqueue(input);
        if (fails) {
          await hold.pass();
          throw new Error('queue refused');
        }
        const result = await inner.enqueue(input);
        await hold.pass();
        return result;
      },
    });
    const m = await w.admin({ notifier });
    atSeconds(w, TD);
    const pa1 = await w.signedIn(m, 'PA1');
    const sa1 = await w.signedIn(m, 'SA1');
    const creating = create(m, pa1.cookie, createBody(a1.id, 'mobile')).then((res) => res);
    await hold.reached;
    const disabled = await setStaffStatus(m, sa1.cookie, pa1.seeded.account.id, 'disable');
    expect(disabled.status, disabled.text).toBe(200);
    hold.open();
    const created = await creating;

    if (fails) expectError(created, 503, 'notice_failed');
    else expectError(created, 409, 'request_not_open');
    const rows = await w.requests();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      state: 'invalid',
      end_reason: 'staff_disabled',
      warned_at: null,
    });
    // No e-mail that tells how to confirm goes out.
    const jobs = await w.jobPayloads();
    expect(jobs.filter((job) => job.templateCode.includes('_message_'))).toEqual([]);
    expect(jobs).toHaveLength(fails ? 1 : 2);

    const c = await w.c();
    expect((await postCodes(c, PERSON_1)).status).toBe(202);
    await expectNoNewCodes(w);
    // No codes went out, so this request has no right codes: this line checks only the neutral answer.
    // TC-R1-115-10 and TC-R1-115-19 send the 2 right codes after the disable.
    expectInvalid(await postComplete(c, PERSON_1, WRONG));
  });

  it('TC-R1-115-08 (api) a create that loses against the disable gives 401 and no request', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    atSeconds(w, TD);
    const pa1 = await w.signedIn(m, 'PA1');
    const sa1 = await w.signedIn(m, 'SA1');
    const hold = holdFactorCheck(m);
    const creating = create(m, pa1.cookie, createBody(a1.id, 'mobile')).then((res) => res);
    await hold.reached;
    const disabled = await setStaffStatus(m, sa1.cookie, pa1.seeded.account.id, 'disable');
    expect(disabled.status, disabled.text).toBe(200);
    hold.open();

    expectError(await creating, 401, 'unauthorized');
    expect(await w.requests()).toEqual([]);
    expect(await w.auditEvents('contact_request.create')).toEqual([]);
    expect(await w.jobPayloads()).toEqual([]);
    expect(eventsOf(m, 'contact_request_admin_error')).toEqual([]);
  });

  it('TC-R1-115-08 (cancel) a cancel of a super admin whose account was disabled gives 401', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    atSeconds(w, TD);
    const pa1 = await w.staff('PA1');
    const sa1 = await w.signedIn(m, 'SA1');
    const sa2 = await w.signedIn(m, 'SA2');
    const [rm = ''] = await w.seedRequests(pa1.account.id, [a1.id]);
    const hold = holdFactorCheck(m);
    const cancelling = m
      .send('post', `${CONTACT_REQUESTS}/${rm}/cancel`, {
        cookie: sa2.cookie,
        body: { reason: 'Wrong person' },
      })
      .then((res) => res);
    await hold.reached;
    const disabled = await setStaffStatus(m, sa1.cookie, sa2.seeded.account.id, 'disable');
    expect(disabled.status, disabled.text).toBe(200);
    hold.open();

    expectError(await cancelling, 401, 'unauthorized');
    expect(await requestState(w, rm)).toEqual({ state: 'waiting', endReason: null });
    expect(await w.auditEvents('contact_request.cancel')).toEqual([]);
    expect(eventsOf(m, 'contact_review_error')).toEqual([]);
  });

  it(`TC-R1-115-14 the disable, a complete and a create at the same time, ${String(RUNS)} times`, async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const [a4] = await w.candidates(1);
    const m = await w.admin();
    const c = await w.c();
    const pa1 = await w.staff('PA1');
    const sa1 = await w.staff('SA1');
    const target = pa1.account.id;
    const before = await deadlocks(w);
    let present = A1.mobile;
    for (let run = 1; run <= RUNS; run += 1) {
      // Each run is in its own hour: the limits of the codes count for 1 hour.
      atSeconds(w, run * TD);
      await w.clearRequests();
      const admin = await w.again(m, sa1);
      if (run > 1) {
        expect((await setStaffStatus(m, admin, target, 'enable')).status).toBe(200);
      }
      const cookie = await w.again(m, pa1);
      // Not the range of `candidates` (98765 20001 and up): A4 has the first number of that range.
      const next = `98765${String(50_000 + run)}`;
      const rm = await openFor(w, a1, 'mobile', { staffId: target, newMobile: next });
      const codes = await sendCodes(w, c, PERSON_1);

      const [disabled, completed, created] = await Promise.all([
        setStaffStatus(m, admin, target, 'disable'),
        postComplete(c, PERSON_1, codes),
        create(m, cookie, createBody(a4?.id ?? '', 'mobile')),
      ]);
      const label = `run ${String(run)}: ${completed.text} ${created.text}`;
      expect(disabled.status, label).toBe(200);
      expect(
        [
          [201, undefined],
          [401, 'unauthorized'],
          [409, 'request_not_open'],
        ],
        label,
      ).toContainEqual(codeOf(created));
      const rows = await w.requests();
      expect(
        rows.filter((row) => row.state === 'waiting'),
        label,
      ).toEqual([]);
      if (completed.status === 204) {
        expect((await requestState(w, rm.id)).state, label).toBe('completed');
        present = next;
      } else {
        expectInvalid(completed);
        expect(await requestState(w, rm.id), label).toEqual(STAFF_DISABLED);
      }
      expect((await contactOf(w, a1.id)).mobile, label).toBe(present);
    }
    expect(await deadlocks(w)).toBe(before);
  }, 120_000);
});
