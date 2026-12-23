// The create of a contact change request (R1-105): who can create it, what it stores, and the
// refused values and accounts. A refused create writes no row and no audit event, and adds no job.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { seedSummary } from './applications-world.js';
import {
  CONTACT_REQUESTS,
  E1,
  KPSI,
  N1,
  PROOF,
  PROOF_KIND,
  REASON,
  codeOf,
  create,
  createBody,
  iso,
  stateOf,
  useContactAdminWorld,
  type ContactAdminWorld,
} from './contact-request-admin-world.js';
import { expectError, expectNoSecret, records } from './staff-world.js';

const world = useContactAdminWorld();
const STAFF_REASON = 'Left the board';
const OLD_MOBILE = '9876500001';
const OLD_EMAIL = 'a1@example.test';

// Nothing changes: the request rows, the audit rows and the jobs are as before fn.
async function expectNothing(w: ContactAdminWorld, fn: () => Promise<void>): Promise<void> {
  const before = await stateOf(w);
  await fn();
  expect(await stateOf(w)).toEqual(before);
}

describe('the staff members that can create a contact change request', () => {
  it('TC-R1-105-11 PU1, VO1, a first password and a wrong origin are refused; PA1 and SA1 create', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    await seedSummary(w, [
      {
        driveCode: KPSI,
        applicationId: 1,
        candidateId: a1.id,
        applicationNo: 'KS26000001',
        state: 'submitted',
        paymentState: 'not_required',
        changedAt: iso(-3600),
      },
    ]);
    const m = await w.admin();
    const body = createBody(a1.id, 'mobile');
    const pu1 = await w.signedIn(m, 'PU1');
    const vo1 = await w.sessionOf(m, await w.staff('VO1'));
    const pa2 = await w.signedIn(m, 'PA2', { mustChange: true });
    const pa1 = await w.signedIn(m, 'PA1');
    const sa1 = await w.signedIn(m, 'SA1');
    await expectNothing(w, async () => {
      expectError(await create(m, pu1.cookie, body), 403, 'forbidden');
      expectError(await create(m, vo1, body), 401, 'unauthorized');
      expectError(await create(m, undefined, body), 401, 'unauthorized');
      expectError(await create(m, pa2.cookie, body), 403, 'password_change_required');
      const evil = await create(m, pa1.cookie, body, { origin: 'https://evil.example' });
      expect(evil.status).toBe(403);
      expect((await create(m, pa1.cookie, body, { origin: null })).status).toBe(403);
    });
    expect(await w.requests()).toEqual([]);
    expect((await create(m, pa1.cookie, body)).status).toBe(201);
    const second = createBody(a2.id, 'mobile', { newMobile: '9876522222' });
    expect((await create(m, sa1.cookie, second)).status).toBe(201);
  });

  it('TC-R1-105-13 the guard reads the account again for each request', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const body = createBody(a1.id, 'mobile');
    const sa1 = await w.signedIn(m, 'SA1');
    const pa1 = await w.signedIn(m, 'PA1');
    const pa2 = await w.signedIn(m, 'PA2');

    const disabled = await m.send('post', `/admin/v1/staff/${pa1.seeded.account.id}/disable`, {
      cookie: sa1.cookie,
      body: { reason: STAFF_REASON },
    });
    expect(disabled.status, disabled.text).toBeLessThan(300);
    expectError(await create(m, pa1.cookie, body), 401, 'unauthorized');

    const changed = await m.send('put', `/admin/v1/staff/${pa2.seeded.account.id}/role`, {
      cookie: sa1.cookie,
      body: { role: 'prb_user', reason: STAFF_REASON },
    });
    expect(changed.status, changed.text).toBeLessThan(300);
    expectError(await create(m, pa2.cookie, body), 403, 'forbidden');
    expect(await w.requests()).toEqual([]);
  });
});

describe('the create of a contact change request', () => {
  it.each([
    ['RM', 'mobile', 0],
    ['RE', 'email', 0],
    ['RB', 'both', 86400],
  ] as const)(
    'TC-R1-105-15 (%s) PA1 creates a request alone: 1 waiting row, and no change of the account',
    async (_name, lost, wait) => {
      const w = world();
      const a1 = await w.candidate('A1');
      const m = await w.admin();
      const { seeded, cookie } = await w.signedIn(m, 'PA1');
      const account = await w.accountRow(a1.id);

      const res = await create(m, cookie, createBody(a1.id, lost));
      expect(res.status, res.text).toBe(201);
      const { id } = res.body as { id: string };
      expect(res.body).toStrictEqual({
        id,
        state: 'waiting',
        completableFrom: iso(wait),
        expiresAt: iso(259200),
      });
      const rows = await w.requests();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id,
        account_id: a1.id,
        lost,
        old_mobile: OLD_MOBILE,
        old_email: OLD_EMAIL,
        new_mobile: lost === 'email' ? null : N1,
        new_email: lost === 'mobile' ? null : E1,
        proof_kind: PROOF_KIND,
        proof_reference: PROOF,
        reason: REASON,
        state: 'waiting',
        end_reason: null,
        requested_by: seeded.account.id,
        requested_at: new Date(iso(0)),
        warned_at: new Date(iso(0)),
        completable_from: new Date(iso(wait)),
        expires_at: new Date(iso(259200)),
      });
      expect(await w.accountRow(a1.id)).toEqual(account);

      // 2 audit events: the create with the reason and masked values, and the warning.
      const created = await w.auditEvents('contact_request.create');
      expect(created).toHaveLength(1);
      expect(created[0]).toMatchObject({
        object_type: 'contact_request',
        object_id: id,
        actor_id: seeded.account.id,
        actor_role: 'prb_admin',
        reason: REASON,
      });
      const text = JSON.stringify(created[0]?.new_value);
      expect(text).toContain(a1.id);
      if (lost !== 'email') expect(text).toContain('98XXXXX111');
      if (lost !== 'mobile') expect(text).toContain('ne***@example.test');
      expect(await w.auditEvents('contact_request.warn')).toHaveLength(1);
      expectNoSecret(JSON.stringify(created), [OLD_MOBILE, OLD_EMAIL, N1, E1, PROOF]);
      // 1 log line of the create, and no value in a log line.
      expect(records(m).filter((record) => record.event === 'contact_request_created')).toEqual([
        expect.objectContaining({ candidateId: a1.id, staffId: seeded.account.id, lost }),
      ]);
      expectNoSecret(m.logs.lines.join('\n'), [OLD_MOBILE, OLD_EMAIL, N1, E1, PROOF, REASON]);
    },
  );

  it('TC-R1-105-16 a used value, the present value and an ID that is not an account are refused', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'PA1');
    await expectNothing(w, async () => {
      const used = [
        [createBody(a1.id, 'mobile', { newMobile: '9876500002' }), 'mobile'],
        [createBody(a1.id, 'email', { newEmail: 'A2@EXAMPLE.TEST' }), 'email'],
        [createBody(a1.id, 'both', { newEmail: 'a2@example.test' }), 'email'],
      ] as const;
      for (const [body, field] of used) {
        const res = await create(m, cookie, body);
        expect(res.status).toBe(409);
        expect(res.body).toStrictEqual({
          error: 'account_exists',
          field,
          requestId: res.headers['x-request-id'],
        });
        expectNoSecret(res.text, [a2.id, 'WBPRB26R0000002', '9876500002', 'a2@example.test']);
      }
      const bad = [
        createBody(a1.id, 'mobile', { newMobile: OLD_MOBILE }),
        createBody(a1.id, 'email', { newEmail: 'A1@example.test' }),
        createBody(a1.id, 'both', { newMobile: OLD_MOBILE }),
        createBody("' or 1=1--", 'mobile'),
        createBody(a1.id, 'mobile', { code: '123456' }),
        createBody(a1.id, 'mobile', { reason: ' ' }),
        createBody(a1.id, 'mobile', { requestedBy: a2.id }),
      ];
      for (const body of bad) expectError(await create(m, cookie, body), 400, 'bad_request');
      const query = await m.send('post', `${CONTACT_REQUESTS}?x=1`, {
        cookie,
        body: createBody(a1.id, 'mobile'),
      });
      expectError(query, 400, 'bad_request');
      expectError(
        await create(m, cookie, createBody(randomUUID(), 'mobile')),
        404,
        'candidate_not_found',
      );
      // replaces: the ID of a request that is not open.
      expectError(
        await create(m, cookie, createBody(a1.id, 'mobile', { replaces: randomUUID() })),
        409,
        'request_not_open',
      );
    });
    expect(await w.requests()).toEqual([]);
  });
});

describe('a held or linked account', () => {
  const held = (candidateId: string, state: string) => ({
    driveCode: KPSI,
    applicationId: 1,
    candidateId,
    applicationNo: 'KS26000001',
    state,
    paymentState: 'not_required',
    changedAt: iso(-3600),
  });

  it.each([
    ['a', 'an application on hold', 'held', undefined, [409, 'account_on_hold']],
    ['b', 'a released hold', 'submitted', undefined, [201, undefined]],
    ['c', 'an active link', undefined, 'link', [409, 'account_linked']],
    ['d', 'a removed link', undefined, 'unlinked', [201, undefined]],
    ['e', 'an open entry with no link', undefined, 'open', [201, undefined]],
  ] as const)('TC-R1-105-17 (%s) %s', async (_run, _name, applicationState, pair, answer) => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'PA1');
    if (applicationState !== undefined) {
      await seedSummary(w, [held(a1.id, applicationState)]);
    }
    if (pair !== undefined) await w.pair(a1.id, a2.id, seeded, pair);
    const run = async () => {
      expect(codeOf(await create(m, cookie, createBody(a1.id, 'mobile')))).toEqual(answer);
    };
    if (answer[0] === 409) await expectNothing(w, run);
    else await run();
    expect(await w.requests()).toHaveLength(answer[0] === 201 ? 1 : 0);
  });
});
