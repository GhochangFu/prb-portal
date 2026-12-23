// The audit log of the contact change by staff (R1-105, design section 14): 1 event for each step
// with the staff member, no secret in a row or in an answer of the audit view, and no change when
// the event cannot be written.
import { checkAuditChain } from '@prb/audit';
import { UA, expectError, expectNoSecret, type ApiApp, type Row } from './account-world.js';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  CANDIDATE_PASSWORD,
  CONTACT_REQUESTS,
  atSeconds,
  create,
  createBody,
  useContactAdminWorld,
  type ContactAdminWorld,
  type Signed,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import {
  A1,
  A2,
  E1,
  LIFE,
  N1,
  PERSON_1,
  PERSON_2,
  PROOF,
  REASON,
  expectInvalid,
  openFor,
  postComplete,
  seedApplication,
  sendCodes,
  tables,
  type SentCodes,
} from './contact-request-world.js';
import { hasSecret } from './helpers.js';

const world = useContactAdminWorld();

const CENTRAL = 'prb_central';
const REFUSE = '/candidate/v1/account/contact-request/refuse';
const AUDIT_EVENTS = '/admin/v1/audit/events';
const N2 = '9876522222';
const N3 = '9876533333';
const CANCEL_REASON = 'Wrong person at the desk';
const TIMEOUT = 60_000;

// The value, and a mobile number also with +91 and with a space.
function formsOf(value: string): string[] {
  if (!/^[0-9]{10}$/.test(value)) return [value];
  const spaced = `${value.slice(0, 5)} ${value.slice(5)}`;
  return [value, `+91${value}`, `+91 ${value}`, spaced];
}

const CONTACT_SECRETS = [A1.mobile, A1.email, A2.mobile, A2.email, N1, N2, N3, E1, PROOF].flatMap(
  formsOf,
);

const cancel = (m: StaffApiApp, cookie: string, id: string): Promise<request.Response> =>
  m.send('post', `${CONTACT_REQUESTS}/${id}/cancel`, { cookie, body: { reason: CANCEL_REASON } });

const refuse = (c: ApiApp, cookie: string): Promise<request.Response> =>
  c.send('post', REFUSE, { cookie });

async function created(
  m: StaffApiApp,
  cookie: string,
  body: Record<string, unknown>,
): Promise<string> {
  const res = await create(m, cookie, body);
  expect(res.status, res.text).toBe(201);
  return (res.body as { id: string }).id;
}

interface Flow {
  m: StaffApiApp;
  pa1: Signed;
  sa1: Signed;
  a1: string;
  ids: Record<'completed' | 'cancelled' | 'refused' | 'invalid' | 'expired', string>;
  codes: string[];
}

// The 5 requests of TC-R1-105-60, all created in the 300 s after the sign-in: completed, cancelled,
// refused, invalid (a hold after the codes) and expired (by time).
async function flow(w: ContactAdminWorld): Promise<Flow> {
  const a1 = await w.candidate('A1');
  const a2 = await w.candidate('A2');
  const m = await w.admin();
  const pa1 = await w.signedIn(m, 'PA1');
  const sa1 = await w.signedIn(m, 'SA1');
  const c = await w.c();
  const codes: string[] = [];
  const coded = async (): Promise<SentCodes> => {
    const sent = await sendCodes(w, c, PERSON_1);
    codes.push(sent.mobileCode, sent.emailCode);
    return sent;
  };

  const completed = await created(m, pa1.cookie, createBody(a1.id, 'mobile'));
  expect((await postComplete(c, PERSON_1, await coded())).status).toBe(204);

  atSeconds(w, 60);
  const cancelled = await created(m, pa1.cookie, createBody(a1.id, 'mobile', { newMobile: N2 }));
  expect((await cancel(m, sa1.cookie, cancelled)).status).toBe(204);

  atSeconds(w, 120);
  const refused = await created(m, pa1.cookie, createBody(a1.id, 'mobile', { newMobile: N2 }));
  const session = await w.login(c, PERSON_1.registrationNo, CANDIDATE_PASSWORD);
  expect((await refuse(c, session)).status).toBe(204);

  atSeconds(w, 180);
  const invalid = await created(m, pa1.cookie, createBody(a1.id, 'email'));
  const sent = await coded();
  await seedApplication(w, a1.id, 'held');
  expectInvalid(await postComplete(c, PERSON_1, sent));

  const expired = await created(m, pa1.cookie, createBody(a2.id, 'mobile', { newMobile: N3 }));
  atSeconds(w, 180 + LIFE);
  return {
    m,
    pa1,
    sa1,
    a1: a1.id,
    ids: { completed, cancelled, refused, invalid, expired },
    codes,
  };
}

// The events of the item, in the order of the log.
async function itemEvents(w: ContactAdminWorld): Promise<Row[]> {
  return (await w.auditEvents()).filter((row) =>
    /^(?:contact_request\.|account\.contact)/.test(String(row.action)),
  );
}

describe('the audit log of the contact change by staff', () => {
  it(
    'TC-R1-105-60 each step has 1 event with its actor, and the end by time has none',
    async () => {
      const w = world();
      const { pa1, sa1, a1, ids } = await flow(w);

      const events = await itemEvents(w);
      expect(events.map((row) => [row.action, row.object_id])).toEqual([
        ['contact_request.create', ids.completed],
        ['contact_request.warn', ids.completed],
        ['account.contact_change', a1],
        ['contact_request.create', ids.cancelled],
        ['contact_request.warn', ids.cancelled],
        ['contact_request.cancel', ids.cancelled],
        ['contact_request.create', ids.refused],
        ['contact_request.warn', ids.refused],
        ['contact_request.refuse', ids.refused],
        ['contact_request.create', ids.invalid],
        ['contact_request.warn', ids.invalid],
        ['contact_request.invalidate', ids.invalid],
        ['contact_request.create', ids.expired],
        ['contact_request.warn', ids.expired],
      ]);

      const of = (action: string): Row[] => events.filter((row) => row.action === action);
      const pa1Of = { actor_id: pa1.seeded.account.id, actor_role: 'prb_admin', device: UA };
      for (const row of of('contact_request.create')) {
        expect(row).toMatchObject({ ...pa1Of, reason: REASON });
        expect(row.ip).toBeTruthy();
      }
      for (const row of of('contact_request.warn')) expect(row).toMatchObject(pa1Of);
      const [cancelled] = of('contact_request.cancel');
      expect(cancelled).toMatchObject({
        actor_id: sa1.seeded.account.id,
        actor_role: 'super_admin',
        device: UA,
        reason: CANCEL_REASON,
      });
      expect(cancelled?.ip).toBeTruthy();
      const [changed] = of('account.contact_change');
      expect(changed).toMatchObject({
        actor_id: null,
        actor_role: 'anonymous',
        new_value: { requestId: ids.completed, requestedBy: pa1.seeded.account.id },
      });
      expect(of('contact_request.refuse')[0]).toMatchObject({
        actor_id: a1,
        actor_role: 'candidate',
      });
      expect(of('contact_request.invalidate')[0]).toMatchObject({
        actor_id: null,
        actor_role: 'anonymous',
        new_value: { reason: 'on_hold' },
      });

      // The request that ended by time only: the row still waits, and no person acted.
      const row = (await w.requests()).find((request) => request.id === ids.expired);
      expect(row).toMatchObject({ state: 'waiting', ended_at: null });

      for (const table of ['audit_event', 'audit_change'] as const) {
        const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
        expect(result, table).toMatchObject({ status: 'ok' });
      }
    },
    TIMEOUT,
  );

  it(
    'TC-R1-105-61 no event, no change row of a request and no audit answer has a secret',
    async () => {
      const w = world();
      const { m, sa1, codes } = await flow(w);
      const secrets = [...CONTACT_SECRETS, ...codes];
      expect(codes).toHaveLength(4);

      const events = await w.auditEvents();
      expect(events.length).toBeGreaterThan(14);
      for (const row of events) expectNoSecret(JSON.stringify(row), secrets);

      const changes = await w.auditChanges('contact_request');
      // 5 creates, 5 warnings, and 4 ends.
      expect(changes).toHaveLength(14);
      const redacted = ['old_mobile', 'old_email', 'new_mobile', 'new_email', 'proof_reference'];
      let markers = 0;
      for (const change of changes) {
        expectNoSecret(JSON.stringify(change), secrets);
        for (const side of [change.old_row, change.new_row] as (Row | null)[]) {
          if (side === null) continue;
          for (const column of redacted) {
            const value = side[column];
            if (value === null || value === undefined) continue;
            markers += 1;
            // No matcher on the value itself: its message would show the value.
            const { redacted: marker, changed, ...rest } = value as Row;
            const ok = marker === true && typeof changed === 'boolean';
            expect(ok && Object.keys(rest).length === 0, `${column} is a marker`).toBe(true);
          }
        }
      }
      expect(markers).toBeGreaterThan(20);
      const problems = await w.central(async (client) => {
        const result = await client.query<Row>('select * from public.audit_trigger_problems()');
        return result.rows;
      });
      expect(problems).toEqual([]);

      // The change rows of the account table keep the form of R1-06: the values in clear.
      const updates = (await w.auditChanges('candidate_account')).filter(
        (change) => (change.new_row as Row | null)?.mobile === N1 && change.old_row !== null,
      );
      expect(updates.map((change) => (change.old_row as Row).mobile)).toContain(A1.mobile);

      // The answers of the audit view: each event and each change row of the request table.
      const cookie = await w.again(m, sa1.seeded);
      const now = await w.central(
        async (client) =>
          (await client.query<{ now: Date }>('select now() as now')).rows[0]?.now.getTime() ?? 0,
      );
      const range = `from=${new Date(now - 3_600_000).toISOString()}&to=${new Date(now + 3_600_000).toISOString()}`;
      const read = async (path: string): Promise<request.Response> => {
        const res = await m.send('get', path, { cookie });
        expect(res.status, res.text).toBe(200);
        return res;
      };
      const list = async (query: string): Promise<{ id: string }[]> => {
        const items: { id: string }[] = [];
        let cursor: string | null = null;
        do {
          const tail: string = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
          const res = await read(`${AUDIT_EVENTS}?${query}&db=central&${range}&limit=200${tail}`);
          // The list of the changes has no value of a row: it can have the rows of each table.
          expectNoSecret(res.text, secrets);
          const page = res.body as { items: { id: string }[]; nextCursor: string | null };
          items.push(...page.items);
          cursor = page.nextCursor;
        } while (cursor !== null);
        return items;
      };
      const shown = await list('source=event');
      const eventIds = new Set(events.map((row) => String(row.id)));
      const own = shown.filter((item) => eventIds.has(item.id));
      expect(own).toHaveLength(events.length);
      for (const { id } of own) {
        expectNoSecret((await read(`${AUDIT_EVENTS}/${id}?db=central`)).text, secrets);
      }
      const listed = new Set((await list('source=change')).map((item) => item.id));
      for (const change of changes) {
        expect(listed.has(String(change.id))).toBe(true);
        const path = `${AUDIT_EVENTS}/${String(change.id)}?source=change&db=central`;
        const res = await read(path);
        expectNoSecret(res.text, secrets);
        expect(res.body).toMatchObject({ tableName: 'contact_request' });
      }
      expect(hasSecret(JSON.stringify(updates), N1)).toBe(true);
    },
    TIMEOUT,
  );

  it('TC-R1-105-62 without the audit event nothing changes and no message goes out', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const sa1 = await w.signedIn(m, 'SA1');
    const c = await w.c();
    const rm = await openFor(w, a1, 'mobile');
    const other = await openFor(w, a2, 'mobile', { newMobile: N3 });
    const sent = await sendCodes(w, c, PERSON_1);
    const session = await w.login(c, PERSON_2.registrationNo, CANDIDATE_PASSWORD);
    const before = await tables(w);
    const jobs = await w.jobPayloads();
    const counts = await w.auditCounts();

    await w.central((client) => client.query('revoke insert on public.audit_event from prb_app'));
    try {
      const steps: [string, () => Promise<request.Response>][] = [
        [
          'create',
          () =>
            create(m, pa1.cookie, createBody(a1.id, 'mobile', { newMobile: N2, replaces: rm.id })),
        ],
        ['cancel', () => cancel(m, sa1.cookie, other.id)],
        ['refuse', () => refuse(c, session)],
        ['complete', () => postComplete(c, PERSON_1, sent)],
      ];
      for (const [name, step] of steps) {
        const res = await step();
        expect([name, res.status]).toEqual([name, 500]);
        expectError(res, 500, 'internal_error');
        expect(await tables(w), name).toEqual(before);
        expect(await w.jobPayloads(), name).toHaveLength(jobs.length);
      }
    } finally {
      await w.central((client) => client.query('grant insert on public.audit_event to prb_app'));
    }
    expect(await w.auditCounts()).toEqual(counts);
    for (const app of [m, c]) expectNoSecret(app.logs.text, CONTACT_SECRETS);

    // With the right back, a step works again.
    expect((await cancel(m, sa1.cookie, other.id)).status).toBe(204);
  });
});
