// The disable of a staff account ends the open contact change requests of this staff member (R1-115,
// rules 1, 2, 4, 5, 8 and 9 of the brief): the requests of other staff stay, a failed disable ends
// none, the audit log, the enable, the daily limit, and no new signal for the candidate.
import { checkAuditChain } from '@prb/audit';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { expectNoSecret, type Row } from './account-world.js';
import {
  CANDIDATE_PASSWORD,
  T0,
  atSeconds,
  create,
  createBody,
  newMobile,
  setStaffStatus,
  stateOf,
  useContactAdminWorld,
  type ContactAdminWorld,
} from './contact-request-admin-world.js';
import {
  A1,
  A2,
  N1,
  PERSON_1,
  PROOF,
  codeJobs,
  contactOf,
  expectInvalid,
  expectNoNewCodes,
  openFor,
  postCodes,
  postComplete,
  requestState,
  sendCodes,
} from './contact-request-world.js';
import { setClock } from './drive-list-world.js';
import { expectError, withBlockedAudit } from './staff-world.js';

const world = useContactAdminWorld();

const CENTRAL = 'prb_central';
const OWN_REQUEST = '/candidate/v1/account/contact-request';
// The time of the disable, in seconds after T0.
const TD = 3600;
const TD_DATE = new Date(T0 + TD * 1000);
const N2 = '9876522222';
const E2 = 'new.a2@example.test';
const ENDED = { state: 'invalid', end_reason: 'staff_disabled', ended_at: TD_DATE };
const NEXT_DAY = '2026-12-28T18:30:00.000Z';

const byId = (rows: Row[], id: string): Row | undefined => rows.find((row) => row.id === id);
const accountsOf = (w: ContactAdminWorld): Promise<Row[]> =>
  w.central(
    async (c) => (await c.query<Row>('select * from public.candidate_account order by id')).rows,
  );
const statusOf = (w: ContactAdminWorld, staffId: string): Promise<unknown> =>
  w.central(
    async (c) =>
      (await c.query<Row>('select status from public.staff_account where id = $1', [staffId]))
        .rows[0]?.status,
  );
const idOf = (res: request.Response): string => {
  expect(res.status, res.text).toBe(201);
  return (res.body as { id: string }).id;
};

describe('the disable of a staff account ends its open contact change requests', () => {
  it('TC-R1-115-01 the open requests of the account end, and the requests of other staff stay', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    const a3 = await w.candidate('A3');
    const [a4, a5] = await w.candidates(2);
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const pa2 = await w.signedIn(m, 'PA2');
    const rm = idOf(await create(m, pa1.cookie, createBody(a1.id, 'mobile')));
    const rb = idOf(
      await create(m, pa1.cookie, createBody(a2.id, 'both', { newMobile: N2, newEmail: E2 })),
    );
    const rp = idOf(
      await create(m, pa2.cookie, createBody(a3.id, 'mobile', { newMobile: newMobile(5) })),
    );
    const [r4 = '', r5 = ''] = await w.seedRequests(pa1.seeded.account.id, [
      a4?.id ?? '',
      a5?.id ?? '',
    ]);
    const replaced = createBody(a5?.id ?? '', 'mobile', {
      newMobile: newMobile(6),
      replaces: r5,
    });
    const r5b = idOf(await create(m, pa2.cookie, replaced));
    const before = await w.requests();
    expect(byId(before, r4)).toMatchObject({ state: 'waiting', warned_at: null });
    const accounts = await accountsOf(w);
    const jobs = await w.jobPayloads();

    atSeconds(w, TD);
    const sa1 = await w.signedIn(m, 'SA1');
    const res = await setStaffStatus(m, sa1.cookie, pa1.seeded.account.id, 'disable');
    expect(res.status, res.text).toBe(200);
    expect(res.body).toStrictEqual({ status: 'disabled' });

    const after = await w.requests();
    for (const id of [rm, rb, r4]) expect(byId(after, id)).toMatchObject(ENDED);
    for (const id of [rp, r5b]) {
      expect(byId(before, id)).toMatchObject({ state: 'waiting' });
      expect(byId(after, id)).toEqual(byId(before, id));
    }
    // It ended before the disable.
    expect(byId(after, r5)).toEqual(byId(before, r5));
    expect(await accountsOf(w)).toEqual(accounts);
    expect(await w.jobPayloads()).toHaveLength(jobs.length);
  });

  it('TC-R1-115-04 a disable that is refused or rolls back ends no request', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const [a4] = await w.candidates(1);
    const m = await w.admin();
    atSeconds(w, TD);
    const pa1 = await w.staff('PA1');
    const pa2 = await w.signedIn(m, 'PA2');
    const sa1 = await w.signedIn(m, 'SA1');
    const sa2 = await w.signedIn(m, 'SA2');
    const target = pa1.account.id;
    const [rm = ''] = await w.seedRequests(target, [a1.id]);
    const [rs = ''] = await w.seedRequests(sa2.seeded.account.id, [a4?.id ?? '']);
    const before = await stateOf(w);

    const runs: [string, number, string, () => Promise<request.Response>][] = [
      [
        '(a) no audit event',
        500,
        'internal_error',
        () =>
          withBlockedAudit(w, 'staff.disable', () =>
            setStaffStatus(m, sa1.cookie, target, 'disable'),
          ),
      ],
      [
        '(b) no reason',
        422,
        'reason_required',
        () => setStaffStatus(m, sa1.cookie, target, 'disable', {}),
      ],
      [
        '(c) the own account',
        409,
        'self_change_refused',
        () => setStaffStatus(m, sa2.cookie, sa2.seeded.account.id, 'disable'),
      ],
      [
        '(d) no permission',
        403,
        'forbidden',
        () => setStaffStatus(m, pa2.cookie, target, 'disable'),
      ],
      [
        '(e) no session',
        401,
        'unauthorized',
        () => setStaffStatus(m, undefined, target, 'disable'),
      ],
    ];
    for (const [name, status, error, run] of runs) {
      const res = await run();
      expect([name, res.status]).toEqual([name, status]);
      expectError(res, status, error);
      expect(await stateOf(w), name).toEqual(before);
      expect(await statusOf(w, target), name).toBe('active');
    }

    // The control: the right disable ends RM, and only RM.
    expect((await setStaffStatus(m, sa1.cookie, target, 'disable')).status).toBe(200);
    const after = await w.requests();
    expect(byId(after, rm)).toMatchObject(ENDED);
    expect(byId(after, rs)).toEqual(byId(before.requests, rs));
  });

  it('TC-R1-115-05 the same disable again changes no request', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const pa1 = await w.staff('PA1');
    const target = pa1.account.id;
    const [rm = ''] = await w.seedRequests(target, [a1.id]);
    atSeconds(w, TD);
    const sa1 = await w.signedIn(m, 'SA1');
    const seeded = (await w.auditChanges('contact_request')).length;

    // The end of the sessions comes after the commit of the disable.
    const spy = vi
      .spyOn(m.runtime().sessions, 'endAll')
      .mockRejectedValueOnce(new Error('redis down'));
    const first = await setStaffStatus(m, sa1.cookie, target, 'disable');
    spy.mockRestore();
    expectError(first, 500, 'internal_error');
    expect(await statusOf(w, target)).toBe('disabled');
    expect(byId(await w.requests(), rm)).toMatchObject(ENDED);

    atSeconds(w, TD + 60);
    const second = await setStaffStatus(m, sa1.cookie, target, 'disable');
    expectError(second, 409, 'no_change');
    expect(byId(await w.requests(), rm)).toMatchObject(ENDED);
    expect(await w.auditChanges('contact_request')).toHaveLength(seeded + 1);
  });

  it('TC-R1-115-16 1 event and 1 change row for each request, with no contact value in clear', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const rm = idOf(await create(m, pa1.cookie, createBody(a1.id, 'mobile')));
    const rb = idOf(
      await create(m, pa1.cookie, createBody(a2.id, 'both', { newMobile: N2, newEmail: E2 })),
    );
    atSeconds(w, TD);
    const sa1 = await w.signedIn(m, 'SA1');
    const old = (await w.auditChanges('contact_request')).length;
    const oldEvents = (await w.auditEvents()).length;

    const res = await setStaffStatus(m, sa1.cookie, pa1.seeded.account.id, 'disable');
    expect(res.status, res.text).toBe(200);

    const events = (await w.auditEvents()).slice(oldEvents);
    expect(events.map((row) => row.action)).toEqual(['staff.disable']);
    const [event] = events;
    const actor = {
      actor_id: sa1.seeded.account.id,
      actor_role: 'super_admin',
      reason: 'Misuse, order 77',
      request_id: res.headers['x-request-id'],
      ip: event?.ip,
    };
    expect(event?.ip).toBeTruthy();
    expect(event).toMatchObject({ ...actor, object_id: pa1.seeded.account.id });

    const changes = (await w.auditChanges('contact_request')).slice(old);
    expect(changes.map((row) => (row.new_row as Row).id).sort()).toEqual([rm, rb].sort());
    for (const change of changes) {
      expect(change).toMatchObject({
        ...actor,
        operation: 'UPDATE',
        old_row: { state: 'waiting', end_reason: null },
        new_row: { state: 'invalid', end_reason: 'staff_disabled' },
      });
      const both = (change.new_row as Row).id === rb;
      for (const side of [change.old_row, change.new_row] as Row[]) {
        for (const column of [
          'old_mobile',
          'old_email',
          'new_mobile',
          'new_email',
          'proof_reference',
        ]) {
          const empty = column === 'new_email' && !both;
          expect(side[column], column).toEqual(empty ? null : { redacted: true, changed: false });
        }
      }
    }
    const secrets = [A1.mobile, A1.email, A2.mobile, A2.email, N1, N2, E2, PROOF];
    expectNoSecret(JSON.stringify([...events, ...changes]), secrets);
    expectNoSecret(m.logs.text, secrets);
    for (const table of ['audit_event', 'audit_change'] as const) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
      expect(result, table).toMatchObject({ status: 'ok' });
    }
  });

  it('TC-R1-115-17 the enable opens no request again, and a PRB admin opens a new one', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const pa1 = await w.staff('PA1');
    const target = pa1.account.id;
    const [rm = ''] = await w.seedRequests(target, [a1.id]);
    atSeconds(w, TD);
    const sa1 = await w.signedIn(m, 'SA1');
    expect((await setStaffStatus(m, sa1.cookie, target, 'disable')).status).toBe(200);
    const ended = byId(await w.requests(), rm);
    expect(ended).toMatchObject(ENDED);
    const changes = (await w.auditChanges('contact_request')).length;

    atSeconds(w, TD + 60);
    const enabled = await setStaffStatus(m, sa1.cookie, target, 'enable', { reason: 'Cleared' });
    expect(enabled.status, enabled.text).toBe(200);
    expect(await w.requests()).toEqual([ended]);
    expect(await w.auditChanges('contact_request')).toHaveLength(changes);

    const pa2 = await w.signedIn(m, 'PA2');
    const jobs = (await w.jobPayloads()).length;
    const body = createBody(a1.id, 'mobile');
    const refused = await create(m, pa2.cookie, { ...body, replaces: rm });
    expectError(refused, 409, 'request_not_open');
    expect(await w.jobPayloads()).toHaveLength(jobs);
    const opened = idOf(await create(m, pa2.cookie, body));
    expect(await requestState(w, opened)).toEqual({ state: 'waiting', endReason: null });
    const warnings = (await w.jobPayloads()).filter((job) =>
      job.templateCode.includes('_warning_'),
    );
    expect(warnings.map((job) => job.recipient).sort()).toEqual([A1.mobile, A1.email].sort());
  });

  it('TC-R1-115-18 a request that the disable ended counts for the daily limit', async () => {
    const w = world();
    const accounts = await w.candidates(12);
    const m = await w.admin();
    const pa1 = await w.staff('PA1');
    const target = pa1.account.id;
    await w.seedRequests(
      target,
      accounts.slice(0, 9).map((account) => account.id),
    );
    atSeconds(w, TD);
    const sa1 = await w.signedIn(m, 'SA1');
    expect((await setStaffStatus(m, sa1.cookie, target, 'disable')).status).toBe(200);
    expect((await w.requests()).map((row) => row.end_reason)).toEqual(
      Array.from({ length: 9 }, () => 'staff_disabled'),
    );
    expect((await setStaffStatus(m, sa1.cookie, target, 'enable')).status).toBe(200);

    const body = (i: number) =>
      createBody(accounts[i]?.id ?? '', 'mobile', { newMobile: newMobile(i) });
    const cookie = await w.again(m, pa1);
    idOf(await create(m, cookie, body(9)));
    const before = await stateOf(w);
    expectError(await create(m, cookie, body(10)), 429, 'daily_limit_reached');
    expect(await stateOf(w)).toEqual(before);
    setClock(w, NEXT_DAY);
    idOf(await create(m, await w.again(m, pa1), body(11)));
  });

  it('TC-R1-115-19 the candidate gets the same answers as with no request', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const [a4] = await w.candidates(1);
    const m = await w.admin();
    const pa1 = await w.staff('PA1');
    const rm = await openFor(w, a1, 'mobile', { staffId: pa1.account.id });
    const c = await w.c();
    atSeconds(w, TD);
    const codes = await sendCodes(w, c, PERSON_1);
    const session = await w.login(c, PERSON_1.registrationNo, CANDIDATE_PASSWORD);
    const sa1 = await w.signedIn(m, 'SA1');
    const done = await setStaffStatus(m, sa1.cookie, pa1.account.id, 'disable');
    expect(done.status, done.text).toBe(200);
    expect(await requestState(w, rm.id)).toEqual({
      state: 'invalid',
      endReason: 'staff_disabled',
    });

    const other = { registrationNo: a4?.registrationNo ?? '', dateOfBirth: '2001-02-03' };
    const before = (await codeJobs(w)).length;
    const pairs: [request.Response, request.Response][] = [
      [
        await postComplete(c, PERSON_1, codes, { ip: '203.0.113.101' }),
        await postComplete(c, other, codes, { ip: '203.0.113.102' }),
      ],
      [
        await postCodes(c, PERSON_1, { ip: '203.0.113.101' }),
        await postCodes(c, other, { ip: '203.0.113.102' }),
      ],
    ];
    const [[complete] = [], [sent] = []] = pairs;
    if (complete === undefined || sent === undefined) throw new Error('no answer');
    expectInvalid(complete);
    expect(sent.status).toBe(202);
    const textOf = (res: request.Response): string =>
      res.text.replaceAll(String(res.headers['x-request-id']), 'any');
    for (const [one, two] of pairs) {
      expect(two.status).toBe(one.status);
      expect(textOf(two)).toBe(textOf(one));
      expect(Object.keys(two.headers as object).sort()).toEqual(
        Object.keys(one.headers as object).sort(),
      );
    }
    await expectNoNewCodes(w, before);

    const open = await c.send('get', OWN_REQUEST, { cookie: session });
    expect(open.status).toBe(200);
    expect(open.body).toStrictEqual({ open: false });
    const refused = await c.send('post', `${OWN_REQUEST}/refuse`, { cookie: session });
    expectError(refused, 409, 'request_not_open');
    for (const res of [...pairs.flat(), open, refused]) {
      expectNoSecret(res.text, ['staff_disabled', pa1.account.name]);
    }
    expect((await contactOf(w, a1.id)).mobile).toBe(A1.mobile);
  });
});
