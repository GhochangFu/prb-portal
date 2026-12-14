// The detail of 1 audit event (R1-28, design §14 point 1): the old value, the new value and the
// link fields. An id belongs to 1 database; the id is a bigint text.
import { describe, expect, it } from 'vitest';
import { EVENTS, R4, ids, useAuditViewWorld } from './audit-view-world.js';
import { expectError, type Row } from './staff-world.js';

const world = useAuditViewWorld();

const ITEM_KEYS = [
  'id',
  'database',
  'recordedAt',
  'actorId',
  'actorRole',
  'action',
  'objectType',
  'objectId',
  'ip',
  'device',
  'reason',
  'orderNo',
  'requestId',
  'linked',
];
const DETAIL_KEYS = [
  ...ITEM_KEYS,
  'seq',
  'prevHash',
  'hash',
  'linkedAt',
  'dbUser',
  'txid',
  'oldValue',
  'newValue',
];

function sameBytes(a: unknown, b: string): boolean {
  return (
    typeof a === 'string' && Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')) === 0
  );
}

describe('the detail of 1 audit event', () => {
  it('TC-R1-28-31: the detail gives the old value, the new value and the link fields', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await w.signedIn('SA1');
    const a = await m.send('get', `${EVENTS}/102?db=central`, { cookie });
    const b = await m.send('get', `${EVENTS}/102`, { cookie });
    for (const res of [a, b]) {
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
    }
    expect(b.text).toBe(a.text);
    const row = await w.central(async (c) => {
      const result = await c.query<Row>(
        'select seq::text as seq, txid::text as txid, hash, prev_hash from public.audit_event where id = 102',
      );
      return result.rows[0];
    });
    if (row === undefined) throw new Error('no row');
    const body = a.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([...DETAIL_KEYS].sort());
    expect(body).toMatchObject({
      id: '102',
      database: 'central',
      recordedAt: '2026-12-08T08:00:00.000Z',
      actorId: await w.id('SA1'),
      actorRole: 'super_admin',
      action: 'staff.role_change',
      objectType: 'staff',
      objectId: await w.id('PU1'),
      ip: '203.0.113.8',
      device: 'prb-test/1.0',
      reason: 'Order 12/2026',
      orderNo: 'PRB/12/2026',
      requestId: null,
      linked: true,
      oldValue: { role: 'prb_user' },
      newValue: { role: 'prb_admin' },
      seq: row.seq,
      hash: row.hash,
      prevHash: row.prev_hash,
      dbUser: 'prb_app',
      txid: row.txid,
    });
    expect(body.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(body.prevHash).toMatch(/^[0-9a-f]{64}$/);
    expect(body.linkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('TC-R1-28-32: an id belongs to 1 database', async () => {
    const w = world();
    await w.seedAE();
    await w.seedAD();
    await w.seedEvents('central', [
      { id: 1, recordedAt: '2026-12-01T00:00:00.000Z', action: 'staff.login' },
    ]);
    const { m, cookie } = await w.signedIn('SA1');
    const drive = await m.send('get', `${EVENTS}/1?db=kpsi26`, { cookie });
    expect(drive.status).toBe(200);
    expect(drive.body).toMatchObject({
      database: 'kpsi26',
      action: 'application.draft_saved',
      newValue: { step: 2 },
    });
    const central = await m.send('get', `${EVENTS}/1?db=central`, { cookie });
    expect(central.status).toBe(200);
    expect(central.body).toMatchObject({ database: 'central', action: 'staff.login' });
    expectError(
      await m.send('get', `${EVENTS}/101?db=kpsi26`, { cookie }),
      404,
      'audit_event_not_found',
    );
  });

  it('TC-R1-28-33: an unlinked event shows null link fields and the read changes no row', async () => {
    const w = world();
    await w.seedEvents('central', [
      { id: 701, recordedAt: '2026-12-08T07:00:00.000Z', unlinked: true },
    ]);
    const { m, cookie } = await w.signedIn('SA1');
    const detail = await m.send('get', `${EVENTS}/701`, { cookie });
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      seq: null,
      hash: null,
      prevHash: null,
      linkedAt: null,
      linked: false,
    });
    const list = await m.send('get', `${EVENTS}?${R4}`, { cookie });
    expect(list.status).toBe(200);
    const item = (list.body as { items: Record<string, unknown>[] }).items.find(
      (one) => one.id === '701',
    );
    expect(item?.linked).toBe(false);
    const seq = await w.central(async (c) => {
      const result = await c.query<{ seq: string | null }>(
        'select seq::text as seq from public.audit_event where id = 701',
      );
      return result.rows[0]?.seq;
    });
    expect(seq).toBeNull();
  });

  it('TC-R1-28-34: the id is a bigint text with no leading zero', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await w.signedIn('SA1');
    const before = await w.auditCounts();
    for (const id of ['9223372036854775807', '999999']) {
      expectError(await m.send('get', `${EVENTS}/${id}`, { cookie }), 404, 'audit_event_not_found');
    }
    for (const id of [
      '9223372036854775808',
      '0',
      '-1',
      '01',
      '1.0',
      '1e3',
      'abc',
      '102%20',
      // 20 digits (built: the RFC 6238 test secret is only in its unit test, TC-R1-07-05).
      '1234567890'.repeat(2),
    ]) {
      const res = await m.send('get', `${EVENTS}/${id}`, { cookie });
      expectError(res, 400, 'bad_request');
    }
    expect(await w.auditCounts()).toEqual(before);
  });

  it('TC-R1-28-36: each column of the maximum length comes complete', async () => {
    const w = world();
    const device = 'আ'.repeat(512);
    const reason = 'র'.repeat(1000);
    const orderNo = 'O'.repeat(100);
    const action = 'a'.repeat(100);
    // The JSON text {"k": "<k>"} of PostgreSQL is 256 KiB.
    const k = 'x'.repeat(262_144 - '{"k": ""}'.length);
    await w.seedEvents('central', [
      {
        id: 703,
        recordedAt: '2026-12-08T07:20:00.000Z',
        device,
        reason,
        orderNo,
        action,
        newValue: JSON.stringify({ k }),
      },
    ]);
    const { m, cookie } = await w.signedIn('SA1');
    const detail = await m.send('get', `${EVENTS}/703`, { cookie });
    expect(detail.status).toBe(200);
    const body = detail.body as Record<string, unknown> & { newValue: { k: string } };
    expect(sameBytes(body.device, device)).toBe(true);
    expect(sameBytes(body.reason, reason)).toBe(true);
    expect(sameBytes(body.orderNo, orderNo)).toBe(true);
    expect(sameBytes(body.action, action)).toBe(true);
    expect(sameBytes(body.newValue.k, k)).toBe(true);
    const list = await m.send('get', `${EVENTS}?${R4}&action=${action}`, { cookie });
    expect(list.status).toBe(200);
    expect(ids(list)).toEqual(['703']);
    const item = (list.body as { items: Record<string, unknown>[] }).items[0];
    expect(sameBytes(item?.device, device)).toBe(true);
    expect(sameBytes(item?.reason, reason)).toBe(true);
    expect(sameBytes(item?.orderNo, orderNo)).toBe(true);
  });

  it('TC-R1-28-37: Bengali text is exact and the object filter is an exact compare', async () => {
    const w = world();
    await w.seedAE();
    const objectId = 'আবেদন-১'.normalize('NFC');
    await w.seedEvents('central', [
      { id: 704, recordedAt: '2026-12-08T07:10:00.000Z', objectType: 'application', objectId },
    ]);
    const { m, cookie } = await w.signedIn('SA1');
    const detail = await m.send('get', `${EVENTS}/105`, { cookie });
    expect(detail.status).toBe(200);
    const body = detail.body as { newValue: { name: string }; reason: string };
    expect(Object.keys(body.newValue)).toEqual(['name']);
    expect(sameBytes(body.newValue.name, 'শেখ রহমান'.normalize('NFC'))).toBe(true);
    expect(sameBytes(body.reason, 'ভুল তথ্য সংশোধন'.normalize('NFC'))).toBe(true);
    for (const text of [objectId, objectId.normalize('NFD')]) {
      const res = await m.send(
        'get',
        `${EVENTS}?${R4}&objectType=application&objectId=${encodeURIComponent(text)}`,
        { cookie },
      );
      expect(res.status).toBe(200);
      expect(ids(res)).toEqual(['704']);
    }
    const none = await m.send(
      'get',
      `${EVENTS}?${R4}&objectType=candidate&objectId=Sk.%20Rahaman`,
      {
        cookie,
      },
    );
    expect(none.status).toBe(200);
    expect(ids(none)).toEqual([]);
  });
});
