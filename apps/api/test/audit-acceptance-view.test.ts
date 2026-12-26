// The audit acceptance test of the audit view (R1-28) (R1-36). A super admin finds each use of the
// portal and each direct SQL change with the view itself, over HTTP; and each read of the view is
// in the log too.
import { withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AUDIT, CHAINS, EVENTS, EXPORT, useAuditViewWorld } from './audit-view-world.js';
import { useAcceptance } from './audit-acceptance-world.js';
import { ME, STAFF } from './staff-world.js';

const world = useAuditViewWorld();
const log = useAcceptance('view', () => world().pg);

type Item = Record<string, unknown>;

describe('the audit view shows the functions and the direct SQL', () => {
  it('TC-R1-36-10 (a) the view shows a function, a direct SQL change and its own reads', async () => {
    const w = world();
    const { m, seeded, cookie } = await w.signedIn('SA1');
    const get = async (path: string): Promise<request.Response> => {
      const res = await m.send('get', path, { cookie });
      expect(res.status, `${path} ${res.text}`).toBe(200);
      return res;
    };
    const now = (await w.dbNow()).getTime();
    const range = `from=${new Date(now - 60_000).toISOString()}&to=${new Date(now + 600_000).toISOString()}`;
    const itemsOf = async (query: string): Promise<Item[]> =>
      ((await get(`${EVENTS}?${query}&${range}&limit=200`)).body as { items: Item[] }).items;

    // A function of the portal: the read of the staff list.
    const read = await get(STAFF);
    // A direct SQL change by the database superuser, with no function of the portal.
    const superuser = await withAdmin(w.pg, 'prb_central', async (client) => {
      const result = await client.query<{ name: string }>(
        'update public.staff_account set name = $2 where id = $1 returning session_user as name',
        [seeded.account.id, 'CHANGED WITH SQL'],
      );
      return result.rows[0]?.name;
    });

    const events = await itemsOf('db=central');
    const own = events.find((item) => item.action === 'staff.list_read');
    expect(own).toBeDefined();
    const event = (await get(`${EVENTS}/${String(own?.id)}?db=central`)).body as Item;
    expect(event).toMatchObject({
      action: 'staff.list_read',
      requestId: read.headers['x-request-id'],
      dbUser: 'prb_admin',
    });

    const changes = await itemsOf('source=change&db=central');
    const change = changes.find((item) => item.dbUser === superuser);
    expect(change).toMatchObject({ tableName: 'staff_account', operation: 'UPDATE' });
    const detail = (await get(`${EVENTS}/${String(change?.id)}?source=change&db=central`))
      .body as Item;
    expect(detail.oldRow).toMatchObject({ name: seeded.account.name });
    expect(detail.newRow).toMatchObject({ name: 'CHANGED WITH SQL' });

    const csv = (await get(`${EXPORT}?source=change&db=central&${range}`)).text;
    expect(csv).toContain('CHANGED WITH SQL');
    await get(CHAINS);

    // The reads of the view are in the log.
    const reads = (await itemsOf('db=central')).map((item) => item.action);
    for (const action of ['list_read', 'event_read', 'export', 'chain_status_read']) {
      expect(reads, AUDIT).toContain(`audit.${action}`);
    }
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
  });

  it('TC-R1-36-10 (b) each function of the audit view is proved', () => {
    log.expectAreaProved();
  });
});
