// R1-68 (owner answer OQ10 of 2026-12-15): the queue of the open holds of a drive in the admin
// group: the list (HL) and 1 hold (HG). Each read is 1 audit event in the drive database. An
// answer has the application numbers, the registration numbers and the names of the 2
// applications, and no account UUID, mobile number, e-mail address or date of birth.
import { describe, expect, it } from 'vitest';
import { AFTER, LAST, driveEvents, setClock } from './submit-world.js';
import {
  ACCOUNTS,
  T1,
  Z0,
  ZM,
  hg,
  hl,
  plain,
  t1,
  useHoldWorld,
  type HoldWorld,
  type Row,
} from './hold-world.js';
import { IPA } from './staff-world.js';

const world = useHoldWorld();

async function listReads(w: HoldWorld, drive: string): Promise<Row[]> {
  return driveEvents(w, drive, 'application_hold.list_read');
}

describe('the queue of the held applications of a drive', () => {
  it('TC-R1-68-50 the queue of a drive shows the held and the valid application, and the read is in the audit log', async () => {
    const w = world();
    const { a1, a2, h2 } = await w.given();
    w.t(900);
    const expected = {
      items: [
        {
          id: h2,
          heldAt: '2024-03-10T06:31:00.000Z',
          trigger: 'submit',
          held: {
            applicationNo: 'TN240000002',
            submittedAt: '2024-03-10T06:31:00.000Z',
            registrationNo: await w.reg(a2),
            name: 'ANANYA MANDAL',
          },
          valid: {
            applicationNo: 'TN240000001',
            submittedAt: '2024-03-10T06:30:00.000Z',
            registrationNo: await w.reg(a1),
            name: 'ANANYA MONDAL',
          },
        },
      ],
      nextCursor: null,
      total: 1,
    };
    const readers: { id: string; role: string }[] = [];
    for (const name of ['PA1', 'SA1'] as const) {
      const { m, seeded, cookie } = await w.staff(name);
      const res = await hl(m, Z0, { cookie });
      expect(res.status, res.text).toBe(200);
      expect(res.body).toStrictEqual(expected);
      for (const word of [a1.id, a2.id, a1.mobile, a2.mobile, a1.email, a2.email, '1995-06-15']) {
        expect(res.text).not.toContain(word);
      }
      readers.push(seeded.account);
    }
    const events = await listReads(w, Z0);
    expect(events).toHaveLength(2);
    events.forEach((event, n) => {
      expect(event).toMatchObject({
        actor_id: readers[n]?.id,
        actor_role: readers[n]?.role,
        ip: IPA,
        object_type: 'application_hold',
        object_id: null,
        old_value: null,
        new_value: { limit: 50, page: 'first', returned: 1, total: 1 },
        reason: null,
      });
      expect(event.request_id).toEqual(expect.any(String));
    });
  });

  it('TC-R1-68-51 only the open holds, in the order held_at then id', async () => {
    const w = world();
    const k1 = await w.seedHold({ heldAt: t1(10) });
    const pair = [await w.seedHold({ heldAt: t1(20) }), await w.seedHold({ heldAt: t1(20) })];
    const k4 = await w.seedHold({ heldAt: t1(30) });
    const { m, seeded, cookie } = await w.staff('PA1');
    await w.setHoldStatus(k4.id, 'released', { decidedBy: seeded.account.id });
    await w.setHoldStatus(k1.id, 'lifted');
    const [k2, k3] = pair.map((hold) => hold.id).sort();

    const res = await hl(m, Z0, { cookie });
    expect(res.status, res.text).toBe(200);
    const body = res.body as { items: { id: string }[]; total: number };
    expect(body.items.map((item) => item.id)).toStrictEqual([k2, k3]);
    expect(body.total).toBe(2);
  });

  it('TC-R1-68-52 an empty list, the limit and the paging', async () => {
    const w = world();
    const { m, cookie } = await w.staff('PA1');
    // (a)
    const a = await hl(m, ZM, { cookie });
    expect(a.status, a.text).toBe(200);
    expect(a.body).toStrictEqual({ items: [], nextCursor: null, total: 0 });

    // (b) 101 open holds with distinct held_at (1 valid application).
    const first = await w.seedHold({ heldAt: t1(1) });
    for (let n = 2; n <= 101; n += 1) await w.seedHold({ heldAt: t1(n), valid: first.valid });
    const page1 = await hl(m, Z0, { cookie }, { limit: '100' });
    expect(page1.status, page1.text).toBe(200);
    const body1 = page1.body as {
      items: { id: string }[];
      nextCursor: string | null;
      total: number;
    };
    expect(body1.items).toHaveLength(100);
    expect(body1.nextCursor).toEqual(expect.any(String));
    expect(body1.total).toBe(101);
    const page2 = await hl(m, Z0, { cookie }, { cursor: body1.nextCursor ?? '' });
    expect(page2.status, page2.text).toBe(200);
    const body2 = page2.body as {
      items: { id: string }[];
      nextCursor: string | null;
      total: number;
    };
    expect(body2.items).toHaveLength(1);
    expect(body2.nextCursor).toBeNull();
    expect(body2.total).toBe(101);
    const ids1 = body1.items.map((item) => item.id);
    expect(ids1).not.toContain(body2.items[0]?.id);
    expect(new Set([...ids1, body2.items[0]?.id]).size).toBe(101);

    // (c)
    const c = await hl(m, Z0, { cookie }, { limit: '1' });
    expect(c.status, c.text).toBe(200);
    const bodyC = c.body as { items: unknown[]; nextCursor: string | null; total: number };
    expect(bodyC.items).toHaveLength(1);
    expect(bodyC.nextCursor).toEqual(expect.any(String));
    expect(bodyC.total).toBe(101);

    // (d)
    const before = (await listReads(w, Z0)).length;
    for (const query of [
      'limit=0',
      'limit=101',
      'limit=050',
      'limit=',
      'cursor=abc',
      'limit=1&limit=2',
    ]) {
      const res = await hl(m, Z0, { cookie }, query);
      expect(res.status, query).toBe(400);
      expect((res.body as { error: string }).error).toBe('bad_request');
      plain(res);
    }
    expect(await listReads(w, Z0)).toHaveLength(before);
  });

  it('TC-R1-68-53 the drive comes only from the path', async () => {
    const w = world();
    const { h2 } = await w.given();
    const a3 = await w.account('A3', { draft: false });
    const a4 = await w.account('A4', { draft: false });
    await w.seedApp(a3, ZM, 'submitted', 'not_required', T1);
    await w.seedApp(a4, ZM, 'submitted', 'not_required', t1(60));
    await w.link(a3, a4);
    const h4 = (await w.holds(ZM))[0]?.id;
    expect(h4).toEqual(expect.any(String));
    await w.pg.guardOff('prb_central', async (c) => {
      await c.query(
        "insert into public.drive_database (drive_code, host, port, database_name, state) values ('wbps26', $1, $2, 'prb_drive_wbps26', 'creating')",
        [w.pg.host, w.pg.port],
      );
    });
    const { m, cookie } = await w.staff('PA1');

    // (a)
    const a = await hl(m, ZM, { cookie });
    expect(a.status, a.text).toBe(200);
    expect((a.body as { items: { id: string }[] }).items.map((item) => item.id)).toStrictEqual([
      h4,
    ]);
    expect(a.text).not.toContain(h2);
    // (b), (c), (e)
    for (const drive of ['zz99', 'wbps26', 'T_NOFEE_2024']) {
      const res = await hl(m, drive, { cookie });
      expect(res.status, drive).toBe(404);
      expect((res.body as { error: string }).error).toBe('drive_not_found');
      plain(res);
    }
    // (d)
    const d = await hl(m, encodeURIComponent("t_nofee_2024' OR '1'='1"), { cookie });
    expect([400, 404]).toContain(d.status);
    expect(['bad_request', 'drive_not_found']).toContain((d.body as { error: string }).error);
    expect(d.text).not.toMatch(/ OR |'|\bselect\b|\bwhere\b/i);
    plain(d);
    // (f)
    const f = await hl(m, Z0, { cookie }, { drive: ZM });
    expect(f.status).toBe(400);
    expect((f.body as { error: string }).error).toBe('bad_request');

    expect(await listReads(w, ZM)).toHaveLength(1);
    expect(await listReads(w, Z0)).toHaveLength(0);
  });

  it('TC-R1-68-54 a Bengali name and a spelling variant are shown as stored', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a3 = await w.account('A3');
    await w.link(a1, a3);
    w.t(0);
    expect((await w.s(a1)).status).toBe(200);
    w.t(60);
    expect((await w.s(a3)).status).toBe(200);
    const hold = await w.holdOf(a3);
    const { m, cookie } = await w.staff('PA1');

    const list = await hl(m, Z0, { cookie });
    expect(list.status, list.text).toBe(200);
    const one = await hg(m, Z0, String(hold?.id), { cookie });
    expect(one.status, one.text).toBe(200);
    const item = (list.body as { items: { held: { name: string }; valid: { name: string } }[] })
      .items[0];
    const view = one.body as { held: { name: string }; valid: { name: string } };
    for (const shown of [item, view]) {
      expect(Buffer.from(shown?.held.name ?? '', 'utf8')).toStrictEqual(
        Buffer.from(ACCOUNTS.A3.name, 'utf8'),
      );
      expect(shown?.held.name.normalize('NFC')).toBe(shown?.held.name);
      expect(Buffer.from(shown?.valid.name ?? '', 'utf8')).toStrictEqual(
        Buffer.from('ANANYA MONDAL', 'utf8'),
      );
    }
  });

  it('TC-R1-68-55 1 hold, and the read is in the audit log', async () => {
    const w = world();
    const { a1, a2, h2 } = await w.given();
    const { m, seeded, cookie } = await w.staff('PA1');
    for (const id of [h2, h2.toUpperCase()]) {
      const res = await hg(m, Z0, id, { cookie });
      expect(res.status, res.text).toBe(200);
      expect(res.body).toStrictEqual({
        id: h2,
        heldAt: '2024-03-10T06:31:00.000Z',
        trigger: 'submit',
        held: {
          applicationNo: 'TN240000002',
          submittedAt: '2024-03-10T06:31:00.000Z',
          registrationNo: await w.reg(a2),
          name: 'ANANYA MANDAL',
        },
        valid: {
          applicationNo: 'TN240000001',
          submittedAt: '2024-03-10T06:30:00.000Z',
          registrationNo: await w.reg(a1),
          name: 'ANANYA MONDAL',
        },
        status: 'open',
        decision: null,
      });
      for (const word of [a1.id, a2.id, a1.mobile, a2.mobile, '1995-06-15']) {
        expect(res.text).not.toContain(word);
      }
    }
    const events = await driveEvents(w, Z0, 'application_hold.read');
    expect(events).toHaveLength(2);
    for (const event of events) {
      expect(event).toMatchObject({
        actor_id: seeded.account.id,
        actor_role: 'prb_admin',
        object_type: 'application_hold',
        object_id: h2,
        old_value: null,
        new_value: null,
      });
    }
  });

  it('TC-R1-68-29 a hold of the last second of the window stays in the queue after the close', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    setClock(w, new Date(Date.parse(LAST) - 60_000).toISOString());
    expect((await w.s(a1)).status).toBe(200);
    setClock(w, LAST);
    const s2 = await w.s(a2);
    expect(s2.status, s2.text).toBe(200);
    expect(await w.app(a2)).toMatchObject({ state: 'held', submitted_at: new Date(LAST) });
    const hold = await w.holdOf(a2);

    setClock(w, AFTER);
    const { m, cookie } = await w.staff('PA1');
    const res = await hl(m, Z0, { cookie });
    expect(res.status, res.text).toBe(200);
    const body = res.body as { items: { id: string; held: { applicationNo: string } }[] };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.id).toBe(hold?.id);
    expect(body.items[0]?.held.applicationNo).toBe(String((await w.app(a2))?.application_no));
  });
});
