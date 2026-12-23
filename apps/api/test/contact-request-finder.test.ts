// The finder of the contact change (R1-105, ruling R1): a PRB admin finds a candidate by the
// registration number, the mobile number, the e-mail address or the name with the date of birth,
// and reads the page of 1 candidate. An answer has only the data of the task, with masked contact
// values. Each read writes 1 audit event with no search text.
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { seedSummary, type SummarySeed } from './applications-world.js';
import {
  CANDIDATES,
  CANDIDATE_PAGE,
  E1,
  FIND,
  KPSI,
  N1,
  PROOF,
  REASON,
  atSeconds,
  closingDrive,
  codeOf,
  iso,
  useContactAdminWorld,
  type ContactAdminWorld,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import { expectError, expectNoSecret } from './staff-world.js';

const world = useContactAdminWorld();

const { A1 } = CANDIDATES;
const REG1 = 'WBPRB26R0000001';
const SEARCHES = [
  { kind: 'registration_no', value: REG1 },
  { kind: 'mobile', value: '9876500001' },
  { kind: 'email', value: 'a1@example.test' },
  { kind: 'name_dob', value: 'ANANYA MONDAL', dateOfBirth: '2003-08-14' },
] as const;

function find(
  m: StaffApiApp,
  cookie: string,
  body: unknown,
  query = '',
): Promise<request.Response> {
  return m.send('post', `${FIND}${query}`, { cookie, body });
}

function page(m: StaffApiApp, cookie: string, id: string, query = ''): Promise<request.Response> {
  return m.send('get', `${CANDIDATE_PAGE}/${id}${query}`, { cookie });
}

// A submitted application of the candidate in the drive.
function application(driveCode: string, candidateId: string, applicationId = 1): SummarySeed {
  return {
    driveCode,
    applicationId,
    candidateId,
    applicationNo: `KS2600000${String(applicationId)}`,
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: iso(-3600),
  };
}

// The new audit rows of fn.
async function eventsAfter(
  w: ContactAdminWorld,
  fn: () => Promise<void>,
): Promise<Record<string, unknown>[]> {
  const before = (await w.auditEvents()).length;
  await fn();
  return (await w.auditEvents()).slice(before);
}

describe('the finder of the contact change', () => {
  it('TC-R1-105-90 PA1 finds A1 in 4 ways, with only the data of the task and masked values', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    await w.candidate('A2');
    await seedSummary(w, [application(KPSI, a1.id)]);
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'PA1');

    for (const search of SEARCHES) {
      const events = await eventsAfter(w, async () => {
        const res = await find(m, cookie, search);
        expect(res.status, search.kind).toBe(200);
        expect(res.body).toStrictEqual({
          items: [
            {
              candidateId: a1.id,
              registrationNo: REG1,
              name: A1.name,
              dateOfBirth: A1.dateOfBirth,
              mobile: '98XXXXX001',
              email: 'a1***@example.test',
            },
          ],
          more: false,
        });
      });
      expect(events, search.kind).toHaveLength(1);
      expect(events[0]).toMatchObject({
        action: 'contact_request.find',
        actor_id: seeded.account.id,
        actor_role: 'prb_admin',
        new_value: { kind: search.kind, candidateIds: [a1.id], more: false },
      });
      expectNoSecret(JSON.stringify(events), [
        search.value,
        ...('dateOfBirth' in search ? [search.dateOfBirth] : []),
      ]);
    }
    // No match: 200 with no item, also 1 event.
    const none = await eventsAfter(w, async () => {
      const res = await find(m, cookie, { kind: 'mobile', value: '9876599999' });
      expect(res.status).toBe(200);
      expect(res.body).toStrictEqual({ items: [], more: false });
    });
    expect(none).toHaveLength(1);
    expect(none[0]?.new_value).toEqual({ kind: 'mobile', candidateIds: [], more: false });

    // The page of A1.
    const events = await eventsAfter(w, async () => {
      const res = await page(m, cookie, a1.id);
      expect(res.status).toBe(200);
      expect(res.body).toStrictEqual({
        candidateId: a1.id,
        registrationNo: REG1,
        name: A1.name,
        dateOfBirth: A1.dateOfBirth,
        mobile: '98XXXXX001',
        email: 'a1***@example.test',
        hasEmail: true,
        requests: [],
        closingDrives: [],
      });
      expectNoSecret(res.text, ['9876500001', 'a1@example.test', 'KS26000001']);
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'contact_request.candidate_read',
      object_id: a1.id,
      actor_id: seeded.account.id,
    });
    expectNoSecret(m.logs.lines.join('\n'), ['9876500001', 'a1@example.test', '2003-08-14', REG1]);
  });

  it('TC-R1-105-90 a bad search and a bad ID give 400, an unknown ID 404, and no event', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'PA1');
    const events = await eventsAfter(w, async () => {
      const bad: unknown[] = [
        { kind: 'application_no', value: 'KS26000001' },
        { kind: 'mobile', value: '9876500001', limit: '1' },
        { kind: 'mobile', value: '9876500001', dateOfBirth: '2003-08-14' },
        { kind: 'mobile', value: 9876500001 },
        { kind: 'mobile', value: ['9876500001'] },
        { kind: 'mobile', value: "' or 1=1--" },
        { kind: 'registration_no', value: '%' },
        { kind: 'email', value: 'a1' },
        { kind: 'name_dob', value: 'ANANYA MONDAL' },
        { kind: 'name_dob', value: 'ANANYA MONDAL', dateOfBirth: '2003-02-30' },
        { kind: 'toString', value: '9876500001' },
        { kind: 'mobile' },
        { value: '9876500001' },
        {},
        [],
        [SEARCHES[1]],
      ];
      for (const body of bad) {
        expectError(await find(m, cookie, body), 400, 'bad_request');
      }
      expectError(await m.send('post', FIND, { cookie }), 400, 'bad_request');
      expectError(await find(m, cookie, SEARCHES[1], '?x=1'), 400, 'bad_request');
      expectError(await page(m, cookie, a1.id, '?x=1'), 400, 'bad_request');
      expectError(await page(m, cookie, 'abc'), 400, 'bad_request');
      expectError(await page(m, cookie, randomUUID()), 404, 'candidate_not_found');
    });
    expect(events).toEqual([]);
  });

  it('TC-R1-105-90 PU1 gets 403 for each request, and no event', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    await seedSummary(w, [application(KPSI, a1.id)]);
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'PU1');
    const events = await eventsAfter(w, async () => {
      for (const search of SEARCHES) {
        expect(codeOf(await find(m, cookie, search))).toEqual([403, 'forbidden']);
      }
      expect(codeOf(await page(m, cookie, a1.id))).toEqual([403, 'forbidden']);
      expect(codeOf(await page(m, cookie, 'abc'))).toEqual([403, 'forbidden']);
    });
    expect(events).toEqual([]);
  });

  it('TC-R1-105-90 a search by name gives at most 20 items, and more', async () => {
    const w = world();
    const made = await w.candidates(21);
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'PA1');
    const res = await find(m, cookie, {
      kind: 'name_dob',
      value: 'RIYA GHOSH',
      dateOfBirth: '2001-02-03',
    });
    expect(res.status).toBe(200);
    const body = res.body as { items: { candidateId: string }[]; more: boolean };
    expect(body.more).toBe(true);
    expect(body.items.map((item) => item.candidateId)).toEqual(
      made.slice(0, 20).map((account) => account.id),
    );
  });

  it('TC-R1-105-90 the page shows the requests with their state at this time and the drives that close in 24 hours', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'PA1');
    const requestId = randomUUID();
    // The state function, as the superuser with no trigger (a seed).
    await w.pg.guardOff('prb_central', async (c) => {
      await c.query(
        'select public.contact_request_open($1, $2, $3, $4, $5, $6, $7, $8, $9, null, 10, $10)',
        [
          requestId,
          a1.id,
          'both',
          N1,
          E1,
          'madhyamik_admit',
          PROOF,
          REASON,
          seeded.account.id,
          iso(0),
        ],
      );
      await c.query('select public.contact_request_warned($1, $2)', [requestId, iso(0)]);
    });
    await closingDrive(w, 't_soon', '2026-12-29T11:59:59+05:30'); // T0 + 86399 s
    await closingDrive(w, 't_later', '2026-12-29T12:00:00+05:30'); // T0 + 86400 s
    await closingDrive(w, 't_over', '2026-12-28T11:59:59+05:30'); // T0 - 1 s
    await closingDrive(w, 't_other', '2026-12-28T18:00:00+05:30'); // no application of A1
    await seedSummary(w, [
      application('t_soon', a1.id, 1),
      application('t_later', a1.id, 2),
      application('t_over', a1.id, 3),
    ]);

    const res = await page(m, cookie, a1.id.toUpperCase());
    expect(res.status).toBe(200);
    const body = res.body as Record<string, unknown>;
    const request = {
      id: requestId,
      lost: 'both',
      state: 'waiting',
      endReason: null,
      requestedAt: iso(0),
      completableFrom: iso(86400),
      expiresAt: iso(259200),
      endedAt: null,
      requestedByName: seeded.account.name,
    };
    expect(body.requests).toStrictEqual([request]);
    expect(body.closingDrives).toStrictEqual([
      { driveCode: 't_soon', name: expect.any(String) as string, closesAt: iso(86399) },
    ]);
    expectNoSecret(res.text, [N1, E1, PROOF, REASON, '9876500001', 'a1@example.test']);

    // At the end of its life the request is expired, with no job and no write.
    atSeconds(w, 259200);
    const later = await page(m, await w.again(m, seeded), a1.id);
    expect((later.body as Record<string, unknown>).requests).toStrictEqual([
      { ...request, state: 'expired' },
    ]);
  });

  it('TC-R1-105-90 the page of an account with no e-mail address', async () => {
    const w = world();
    const a4 = await w.candidate('A4');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'PA1');
    const res = await page(m, cookie, a4.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: '', hasEmail: false, mobile: '98XXXXX004' });
  });
});
