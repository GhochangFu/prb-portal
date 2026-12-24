// The audit event of the helpdesk search (R1-25, design §14 point 1): each search writes 1 event
// helpdesk.search with the kind and the IDs found, never the search text. A database error gives
// 500 with no detail.
import { describe, expect, it } from 'vitest';
import { S, useHelpdeskWorld } from './helpdesk-world.js';
import { IPA, expectActor, expectError } from './staff-world.js';

const world = useHelpdeskWorld();

describe('the audit of the helpdesk search', () => {
  it('TC-R1-25-51 each search writes 1 event with the kind and the IDs found', async () => {
    const w = world();
    const ids = await w.hw();
    const { m, seeded, cookie } = await w.signedIn('SA1');
    const before = await w.auditCounts();
    const a = await S(m, cookie, { kind: 'mobile', value: '9876543210' });
    const b = await S(m, cookie, {
      kind: 'name_dob',
      value: 'RAHIM SHEIKH',
      dateOfBirth: '1998-05-02',
    });
    const c = await S(m, cookie, { kind: 'email', value: 'nobody@example.com' });
    for (const res of [a, b, c]) expect(res.status, res.text).toBe(200);
    const after = await w.auditCounts();
    expect(after).toEqual({ event: before.event + 3, change: before.change });
    const events = await w.helpdeskEvents();
    expect(events).toHaveLength(3);
    const values = [
      { kind: 'mobile', resultCount: 1, more: false, candidateIds: [ids.H1] },
      { kind: 'name_dob', resultCount: 2, more: false, candidateIds: [ids.H3, ids.H4] },
      { kind: 'email', resultCount: 0, more: false, candidateIds: [] },
    ];
    for (const [index, res] of [a, b, c].entries()) {
      const row = events[index];
      if (row === undefined) throw new Error('no event');
      expect(row).toMatchObject({
        action: 'helpdesk.search',
        object_type: 'candidate',
        object_id: null,
        old_value: null,
      });
      expect(row.new_value).toStrictEqual(values[index]);
      expectActor(row, seeded.account, IPA, res);
      const text = JSON.stringify(row);
      for (const value of ['9876543210', 'RAHIM', '1998-05-02', 'nobody@']) {
        expect(text).not.toContain(value);
      }
    }
  });

  it('TC-R1-25-59 a stopped central database gives 500 with no detail, then 200', async () => {
    const w = world();
    await w.hw();
    const { m, cookie } = await w.signedIn('SA1');
    const body = { kind: 'mobile', value: '9876543210' };
    await w.central(async (client) => {
      await client.query('revoke connect on database prb_central from prb_app');
      await client.query(
        "select pg_terminate_backend(pid) from pg_stat_activity where usename = 'prb_admin' and datname = 'prb_central'",
      );
    });
    try {
      const res = await S(m, cookie, body);
      expect([500, 503]).toContain(res.status);
      expectError(res, res.status, 'internal_error');
      for (const word of ['select', 'prb_central', String(w.pg.port), w.pg.host, ' at ']) {
        expect(res.text).not.toContain(word);
      }
    } finally {
      await w.central((client) => client.query('grant connect on database prb_central to prb_app'));
    }
    const res = await S(m, cookie, body);
    expect(res.status, res.text).toBe(200);
  });
});
