// The audit event, the errors and the logs of the message search (R1-114, design §14 and §16): 1
// event for each answer, no message without an event, and no search text, recipient or message
// text in a log line, a span, a metric, a URL or an event.
import type { Server } from 'node:http';
import { checkAuditChain } from '@prb/audit';
import { createTelemetryMemory } from '@prb/telemetry';
import { afterEach, describe, expect, it } from 'vitest';
import { useContactAdminWorld, type ContactAdminWorld } from './contact-request-admin-world.js';
import {
  APP1,
  CODE,
  M1,
  MAIL1,
  N1_SUBJECT,
  N1_TEXT,
  S1_TEXT,
  eventsAfter,
  given,
  search,
} from './messages-world.js';
import { UUID_V4 } from './helpers.js';
import { IPA, UA, expectError, expectNoSecret, withBlockedAudit } from './staff-world.js';
import { spanText } from './telemetry/hit.js';

const memory = createTelemetryMemory();
const world = useContactAdminWorld({ telemetry: { memory } });

const NOBODY = '9876599999';
const RUNS = 20;

const undo: (() => Promise<unknown>)[] = [];
// Registered after the hooks of the world: it runs before the world ends.
afterEach(async () => {
  for (const step of undo.splice(0)) await step();
});

// Each read of a message fails with an error of the database that has the recipient.
async function breakMessages(w: ContactAdminWorld): Promise<void> {
  await w.central(async (c) => {
    await c.query(
      "create function public.test_bad_message(text) returns boolean language plpgsql as $$ begin raise exception 'bad message to %', $1; end $$",
    );
    await c.query('alter table public.notification_log rename to test_messages');
    await c.query(
      'create view public.notification_log as select * from public.test_messages where public.test_bad_message(recipient)',
    );
    await c.query('grant select on public.notification_log to prb_admin');
  });
  undo.push(() =>
    w.central(async (c) => {
      await c.query('drop view public.notification_log');
      await c.query('alter table public.test_messages rename to notification_log');
      await c.query('drop function public.test_bad_message(text)');
    }),
  );
}

describe('the audit and the logs of the message search', () => {
  it('TC-R1-114-25 each search writes 1 event with the IDs and no value', async () => {
    const w = world();
    const { m, a1, pa1, pa1Id, s1, n1 } = await given(w);
    const cases = [
      ['mobile', M1, { messageIds: [s1], resultCount: 1 }],
      ['email', MAIL1, { messageIds: [n1], resultCount: 1 }],
      ['application_no', APP1, { messageIds: [s1, n1], resultCount: 2, candidateIds: [a1] }],
      ['mobile', NOBODY, { messageIds: [], resultCount: 0 }],
    ] as const;
    for (const [kind, value, expected] of cases) {
      const events = await eventsAfter(w, async () => {
        expect((await search(m, pa1, { kind, value })).status).toBe(200);
      });
      expect(events, kind).toHaveLength(1);
      expect(events[0]).toMatchObject({
        action: 'message.search',
        object_type: 'notification_log',
        actor_id: pa1Id,
        actor_role: 'prb_admin',
        ip: IPA,
        device: UA,
      });
      expect(events[0]?.new_value).toStrictEqual({ kind, more: false, ...expected });
      expectNoSecret(JSON.stringify(events), [value, S1_TEXT, N1_TEXT, N1_SUBJECT, CODE]);
    }
  });

  it('TC-R1-114-26 a repeated search and 2 searches at the same time: 1 event for each answer', async () => {
    const w = world();
    const { m, pa1, pa1Id, s1 } = await given(w);
    const pu8 = await w.signedIn(m, 'PU8');
    const body = { kind: 'mobile', value: M1 };
    const again = await eventsAfter(w, async () => {
      const first = await search(m, pa1, body);
      const second = await search(m, pa1, body);
      expect(first.status).toBe(200);
      expect(second.body).toEqual(first.body);
    });
    expect(again).toHaveLength(2);

    const events = await eventsAfter(w, async () => {
      for (let run = 0; run < RUNS; run += 1) {
        const answers = await Promise.all([search(m, pa1, body), search(m, pu8.cookie, body)]);
        for (const res of answers) {
          expect(res.status).toBe(200);
          expect(res.body).toMatchObject({ items: [{ id: s1 }] });
        }
      }
    });
    const by = (id: string) => events.filter((event) => event.actor_id === id).length;
    expect([events.length, by(pa1Id), by(pu8.seeded.account.id)]).toEqual([2 * RUNS, RUNS, RUNS]);

    await w.pg.link('prb_central');
    const chain = await checkAuditChain({
      url: w.pg.appUrl,
      database: 'prb_central',
      table: 'audit_event',
    });
    expect(chain).toMatchObject({ status: 'ok', firstBrokenSeq: null });
  });

  it('TC-R1-114-27 no person sees a message without an event', async () => {
    const w = world();
    const { m, pa1 } = await given(w);
    const events = await eventsAfter(w, () =>
      withBlockedAudit(w, 'message.search', async () => {
        const res = await search(m, pa1, { kind: 'email', value: MAIL1 });
        expectError(res, 500, 'internal_error');
        expectNoSecret(res.text, [N1_TEXT, N1_SUBJECT, MAIL1, 'audit blocked']);
      }),
    );
    expect(events).toEqual([]);
  });

  it('TC-R1-114-28 an error of the database shows no value', async () => {
    const w = world();
    const { m, pa1, pa1Id } = await given(w);
    await breakMessages(w);
    const lines = m.logs.lines.length;
    const events = await eventsAfter(w, async () => {
      const res = await search(m, pa1, { kind: 'mobile', value: M1 });
      expect(res.status).toBe(500);
      const { requestId } = res.body as { requestId: unknown };
      expect(requestId).toMatch(UUID_V4);
      expect(res.body).toStrictEqual({ error: 'internal_error', requestId });
      const failed = m.logs.lines
        .slice(lines)
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((line) => line.event === 'message_search_error');
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({ accountId: pa1Id, requestId, errorCode: 'P0001' });
    });
    expect(events).toEqual([]);
    expectNoSecret(m.logs.text, [M1, 'bad message']);
  });

  it('TC-R1-114-29 no log line, span, metric, URL or event has a value or a text', async () => {
    const w = world();
    const { m, pa1 } = await given(w);
    const pu1 = await w.signedIn(m, 'PU1');
    const urls: string[] = [];
    (m.server as Server).prependListener('request', (req) => {
      urls.push(req.url ?? '', req.headers.referer ?? '');
    });
    const events = await eventsAfter(w, async () => {
      for (const [cookie, kind, value, status] of [
        [pa1, 'mobile', M1, 200],
        [pa1, 'mobile', '+91 98765-00001', 200],
        [pa1, 'email', MAIL1, 200],
        [pa1, 'application_no', APP1, 200],
        [pa1, 'application_no', 'KS26000099', 200],
        [pu1.cookie, 'mobile', M1, 403],
        [undefined, 'mobile', M1, 401],
        [pa1, 'mobile', '98765000011', 400],
        [pa1, 'email', 'bad.address@', 400],
        [pa1, 'application_no', "KS26000001' or 1=1--", 400],
      ] as const) {
        expect((await search(m, cookie, { kind, value })).status, value).toBe(status);
      }
      await breakMessages(w);
      expect((await search(m, pa1, { kind: 'mobile', value: M1 })).status).toBe(500);
    });
    expect(events).toHaveLength(5);

    const secrets = [
      M1,
      '98765-00001',
      '98******01',
      MAIL1,
      'a1***@example.test',
      APP1,
      'KS26000099',
      '98765000011',
      'bad.address',
      '1=1',
      S1_TEXT,
      'Dear User',
      CODE,
      N1_SUBJECT,
      N1_TEXT,
    ];
    expect(m.logs.lines.length).toBeGreaterThan(0);
    expectNoSecret(m.logs.text, secrets);
    const spans = memory.spans.map(spanText);
    expect(spans.length).toBeGreaterThan(5);
    expectNoSecret(spans.join('\n'), secrets);
    const labels = (await memory.points()).map((p) => JSON.stringify([p.metric, p.attributes]));
    expect(labels.length).toBeGreaterThan(0);
    expectNoSecret(labels.join('\n'), secrets);
    expect(urls.length).toBeGreaterThan(10);
    expectNoSecret(urls.join('\n'), secrets);
    expectNoSecret(
      JSON.stringify(events.map((e) => [e.new_value, e.old_value, e.object_id, e.reason])),
      secrets,
    );
  });
});
