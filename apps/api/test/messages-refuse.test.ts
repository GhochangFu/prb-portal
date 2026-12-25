// The refusals of the message search (R1-114): a bad body, the boundaries of the values, hostile
// texts, and each caller with no permission. A refused search writes no event and shows nothing.
import { describe, expect, it } from 'vitest';
import { CANDIDATE_PASSWORD, useContactAdminWorld } from './contact-request-admin-world.js';
import {
  APP1,
  M1,
  MAIL1,
  S1_TEXT,
  clearMessages,
  eventsAfter,
  given,
  saveMessages,
  search,
  S1,
} from './messages-world.js';
import { SESSION, STAFF, expectError, expectNoSecret } from './staff-world.js';

const world = useContactAdminWorld();

const RIGHT = { kind: 'mobile', value: M1 };
const BAD_BODIES: [string, unknown][] = [
  ['no body', undefined],
  ['a list', []],
  ['an empty object', {}],
  ['no kind', { value: M1 }],
  ['no value', { kind: 'mobile' }],
  ['name_dob', { kind: 'name_dob', value: 'ANANYA MONDAL' }],
  ['toString', { kind: 'toString', value: M1 }],
  ['Mobile', { kind: 'Mobile', value: M1 }],
  ['a number', { kind: 'mobile', value: Number(M1) }],
  ['a list value', { kind: 'mobile', value: [M1] }],
  ['an object value', { kind: 'mobile', value: { $ne: M1 } }],
  ['null', { kind: 'mobile', value: null }],
  ['the empty text', { kind: 'mobile', value: '' }],
  ['an extra key', { ...RIGHT, limit: '1000' }],
];

describe('the refusals of the message search', () => {
  it('TC-R1-114-20 a bad body or a query parameter gives 400 and no event', async () => {
    const w = world();
    const { m, pa1 } = await given(w);
    const events = await eventsAfter(w, async () => {
      for (const [name, body] of BAD_BODIES) {
        const res = await search(m, pa1, body);
        expect(res.status, name).toBe(400);
        expectError(res, 400, 'bad_request');
        expectNoSecret(res.text, [M1]);
      }
      const query = await search(m, pa1, RIGHT, { query: `?value=${M1}` });
      expectError(query, 400, 'bad_request');
      expectNoSecret(query.text, [M1]);
    });
    expect(events).toEqual([]);
  });

  it('TC-R1-114-21 the boundaries of the 3 values', async () => {
    const w = world();
    const { m, pa1 } = await given(w);
    // 64 letters, the @, then labels of at most 63 letters.
    const domain = (length: number) => {
      const labels = `${'d'.repeat(63)}.${'e'.repeat(63)}.`;
      return `${labels}${'f'.repeat(length - labels.length - 3)}.in`;
    };
    const email = (length: number) => `${'a'.repeat(64)}@${domain(length - 65)}`;
    expect([email(254).length, email(255).length]).toEqual([254, 255]);
    const cases: [string, string, number][] = [
      ['mobile', '987650000', 400],
      ['mobile', '98765000011', 400],
      ['mobile', '5876500001', 400],
      ['mobile', '৯৮৭৬৫০০০০১', 400],
      ['mobile', `${M1}${' '.repeat(11)}`, 400],
      ['email', email(254), 200],
      ['email', email(255), 400],
      ['email', 'a1', 400],
      ['email', 'a1@', 400],
      ['application_no', 'KS2600000', 400],
      ['application_no', 'KS26000001', 200],
      ['application_no', 'KS2600000001', 200],
      ['application_no', 'KS26000000001', 400],
    ];
    const events = await eventsAfter(w, async () => {
      for (const [kind, value, status] of cases) {
        const res = await search(m, pa1, { kind, value });
        expect(res.status, `${kind} ${value}`).toBe(status);
        if (status === 400) expectError(res, 400, 'bad_request');
      }
    });
    expect(events).toHaveLength(3);
  });

  it('TC-R1-114-22 a hostile text gives a 4xx answer without the text', async () => {
    const w = world();
    const { m, pa1 } = await given(w);
    const values = [
      "' or 1=1--",
      '%',
      `${M1}\u0000`,
      '<script>alert(1)</script>',
      'x'.repeat(1_000_000),
    ];
    const before = await w.auditCounts();
    for (const kind of ['mobile', 'email', 'application_no']) {
      for (const value of values) {
        const res = await search(m, pa1, { kind, value });
        // 413: the limit of a body comes first.
        const status = value.length > 1000 ? 413 : 400;
        expect(res.status, `${kind} ${value.slice(0, 20)}`).toBe(status);
        if (value !== '%') expect(res.text).not.toContain(value.slice(0, 20));
      }
    }
    expect(await w.auditCounts()).toEqual(before);
    const count = await w.central((c) =>
      c.query('select count(*)::int as n from public.notification_log'),
    );
    expect(count.rows).toEqual([{ n: 3 }]);
  });

  it('TC-R1-114-23 only a staff member with message.search gets an answer', async () => {
    const w = world();
    const { m, pa1 } = await given(w);
    const ended = await w.signedIn(m, 'PA2');
    expect((await m.send('delete', SESSION, { cookie: ended.cookie })).status).toBe(204);
    const c = await w.c();
    const candidate = await w.login(c, M1, CANDIDATE_PASSWORD);
    const vo1 = await w.sessionOf(m, await w.staff('VO1'));
    const pu1 = await w.signedIn(m, 'PU1');
    const pu8 = await w.signedIn(m, 'PU8');
    const sa1 = await w.signedIn(m, 'SA1');

    const refused = await eventsAfter(w, async () => {
      for (const [name, cookie] of [
        ['no cookie', undefined],
        ['an ended session', ended.cookie],
        ['a candidate session', candidate],
        ['VO1', vo1],
      ] as const) {
        const res = await search(m, cookie, RIGHT);
        expect(res.status, name).toBe(401);
        expectError(res, 401, 'unauthorized');
      }
      for (const res of [
        await search(m, pu1.cookie, RIGHT),
        await search(m, pa1, RIGHT, { origin: 'https://evil.example' }),
      ]) {
        expect(res.status).toBe(403);
        expectNoSecret(res.text, ['message.search', M1, S1_TEXT]);
      }
    });
    expect(refused).toEqual([]);

    const events = await eventsAfter(w, async () => {
      for (const cookie of [pu8.cookie, pa1, sa1.cookie]) {
        expect((await search(m, cookie, RIGHT)).status).toBe(200);
      }
    });
    expect(events.map((event) => event.actor_role)).toEqual([
      'prb_user',
      'prb_admin',
      'super_admin',
    ]);
  });

  it('TC-R1-114-24 a grant and its revoke apply to the next request', async () => {
    const w = world();
    await clearMessages(w);
    await saveMessages(w, S1);
    const m = await w.admin();
    const sa1 = await w.signedIn(m, 'SA1');
    const pu1 = await w.signedIn(m, 'PU1');
    const path = `${STAFF}/${pu1.seeded.account.id}/permissions`;
    const grant = (driveCode?: string) =>
      m.send('post', path, {
        cookie: sa1.cookie,
        body: {
          code: 'message.search',
          reason: 'Helpdesk duty, order 12',
          ...(driveCode === undefined ? {} : { driveCode }),
        },
      });
    expect((await search(m, pu1.cookie, RIGHT)).status).toBe(403);
    expectError(await grant('kpsi26'), 422, 'scope_not_allowed');
    expect((await search(m, pu1.cookie, RIGHT)).status).toBe(403);

    const made = await grant();
    expect(made.status, made.text).toBe(201);
    expect((await search(m, pu1.cookie, RIGHT)).status).toBe(200);
    for (const [kind, value] of [
      ['email', MAIL1],
      ['application_no', APP1],
    ]) {
      expect((await search(m, pu1.cookie, { kind, value })).status).toBe(200);
    }

    const grants = await w.central((c) =>
      c.query<{ id: string }>(
        'select id from public.staff_permission_grant where account_id = $1 and code = $2',
        [pu1.seeded.account.id, 'message.search'],
      ),
    );
    const id = grants.rows[0]?.id ?? '';
    const revoked = await m.send('delete', `${path}/${id}`, {
      cookie: sa1.cookie,
      body: { reason: 'Duty ended' },
    });
    expect(revoked.status, revoked.text).toBe(204);
    expectError(await search(m, pu1.cookie, RIGHT), 403, 'forbidden');
  });
});
