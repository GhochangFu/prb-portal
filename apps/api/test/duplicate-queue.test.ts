// The queue routes of the duplicate check (R1-08) in the admin group M: the list of the entries
// (DL) and 1 entry (DG), with the permission duplicate.check.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DUPLICATES,
  R1,
  T0,
  useDuplicateWorld,
  type Candidate,
  type DuplicateWorld,
  type StaffApiApp,
} from './duplicate-world.js';
import { expectActor, expectError, IPA, STAFF, type Row } from './staff-world.js';

const world = useDuplicateWorld();

interface QueueBody {
  items: {
    id: string;
    status: string;
    detectedAt: string;
    score: number;
    accounts: {
      registrationNo: string;
      name: string;
      fatherName: string | null;
      motherName: string | null;
    }[];
  }[];
  nextCursor: string | null;
  total: number;
  drives: string[];
}

interface EntryBody {
  id: string;
  status: string;
  detectedAt: string;
  score: number;
  fields: Record<string, boolean>;
  accounts: Record<string, unknown>[];
  decision: Record<string, unknown> | null;
}

const iso = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString();

// M and the session of PU4.
async function pu4(w: DuplicateWorld): Promise<{ m: StaffApiApp; cookie: string }> {
  const seeded = await w.staff('PU4');
  const m = await w.admin();
  return { m, cookie: await w.staffLogin(m, seeded) };
}

function dl(m: StaffApiApp, cookie: string | undefined, query = '') {
  return m.send('get', `${DUPLICATES}${query}`, cookie === undefined ? {} : { cookie });
}

function dg(m: StaffApiApp, cookie: string | undefined, id: string) {
  return m.send('get', `${DUPLICATES}/${id}`, cookie === undefined ? {} : { cookie });
}

async function entryRow(w: DuplicateWorld, id: string): Promise<Row | undefined> {
  return (await w.entries()).find((row) => row.id === id);
}

// The candidates C1 and C2 and the open entry e12 (made by the check).
async function e12World(w: DuplicateWorld): Promise<{ c1: Candidate; c2: Candidate; e12: string }> {
  const c1 = await w.candidate('C1');
  const c2 = await w.candidate('C2');
  await w.settle();
  const row = await w.entryOf(c1, c2);
  if (row === undefined) throw new Error('no entry e12');
  return { c1, c2, e12: row.id as string };
}

// The codes of the ready drives of the world, in "C" order (R1-26: the drives of the list answer).
async function readyDrives(w: DuplicateWorld): Promise<string[]> {
  return w.central(async (c) =>
    (
      await c.query<{ drive_code: string }>(
        'select drive_code from public.drive_database where state = $1 order by drive_code collate "C"',
        ['ready'],
      )
    ).rows.map((row) => row.drive_code),
  );
}

function noSqlText(text: string): void {
  for (const word of ['select', 'duplicate_entry', 'candidate_account', 'SQLSTATE']) {
    expect(text).not.toContain(word);
  }
}

describe('the queue of the duplicate check', () => {
  it('TC-R1-08-51 the list gives the open entries, oldest first, with only the data of the task', async () => {
    const w = world();
    const c: Record<string, Candidate> = {};
    for (const name of ['C1', 'C2', 'C3', 'C4', 'C8', 'C9'] as const) {
      c[name.toLowerCase()] = await w.candidate(name);
    }
    const pick = (key: string): Candidate => {
      const one = c[key];
      if (one === undefined) throw new Error(key);
      return one;
    };
    const decider = await w.staff('SA1');
    w.at(0);
    const e12 = await w.seedEntry(pick('c1'), pick('c2'));
    w.at(60);
    await w.seedEntry(pick('c3'), pick('c4'), { status: 'not_duplicate', decidedBy: decider });
    w.at(120);
    const e89 = await w.seedEntry(pick('c8'), pick('c9'));
    const { m, cookie } = await pu4(w);

    const res = await dl(m, cookie);

    expect(res.status).toBe(200);
    const body = res.body as QueueBody;
    expect(body.items.map((item) => item.id)).toStrictEqual([e12, e89]);
    expect(body.nextCursor).toBeNull();
    expect(body.total).toBe(2);
    expect(body.drives).toStrictEqual(await readyDrives(w));
    expect(body.drives.length).toBeGreaterThan(0);
    for (const item of body.items) {
      expect(Object.keys(item).sort()).toStrictEqual(
        ['accounts', 'detectedAt', 'id', 'score', 'status'].sort(),
      );
      expect(item.status).toBe('open');
      expect(item.accounts).toHaveLength(2);
      for (const account of item.accounts) {
        expect(Object.keys(account).sort()).toStrictEqual(
          ['fatherName', 'motherName', 'name', 'registrationNo'].sort(),
        );
      }
      const numbers = item.accounts.map((account) => account.registrationNo);
      expect(numbers).toStrictEqual([...numbers].sort());
    }
    expect(body.items[0]?.detectedAt).toBe(iso(0));
    expect(
      body.items[0]?.accounts.map((account) => [
        account.name,
        account.fatherName,
        account.motherName,
      ]),
    ).toStrictEqual([
      ['ANANYA MONDAL', 'SUBRATA MONDAL', 'MITA MONDAL'],
      ['ANANYA MANDAL', 'SUBRATA MANDAL', 'MITA MONDAL'],
    ]);
    for (const one of Object.values(c)) {
      expect(res.text).not.toContain(one.account.id);
      expect(res.text).not.toContain(one.mobile);
      expect(res.text).not.toContain(`c${one.mobile}@example.test`);
    }
    expect(res.text).not.toContain('aadhaar');
    expect(res.text).not.toContain('$argon2id$');
  });

  it('TC-R1-08-52 the limits of the query', async () => {
    const w = world();
    const c1 = await w.candidate('C1', { saved: false });
    const c2 = await w.candidate('C2', { saved: false });
    const c3 = await w.candidate('C3', { saved: false });
    const c4 = await w.candidate('C4', { saved: false });
    const decider = await w.staff('SA1');
    w.at(0);
    const e1 = await w.seedEntry(c1, c2);
    w.at(10);
    const e2 = await w.seedEntry(c1, c3);
    w.at(20);
    const e3 = await w.seedEntry(c1, c4);
    w.at(30);
    const e4 = await w.seedEntry(c2, c3, { status: 'duplicate', decidedBy: decider });
    const { m, cookie } = await pu4(w);
    const ids = (res: { body: unknown }) => (res.body as QueueBody).items.map((item) => item.id);

    const a = await dl(m, cookie, '?limit=1');
    expect(a.status).toBe(200);
    expect(ids(a)).toStrictEqual([e1]);
    const cursor = (a.body as QueueBody).nextCursor;
    expect(cursor).not.toBeNull();
    const b = await dl(m, cookie, `?limit=1&cursor=${cursor ?? ''}`);
    expect(ids(b)).toStrictEqual([e2]);
    const c = await dl(m, cookie, '?limit=100');
    expect(ids(c)).toStrictEqual([e1, e2, e3]);
    expect((c.body as QueueBody).nextCursor).toBeNull();
    const d = await dl(m, cookie, '?status=duplicate');
    expect(ids(d)).toStrictEqual([e4]);
    const e = await dl(m, cookie, '?status=not_duplicate');
    expect(ids(e)).toStrictEqual([]);

    const text = cursor ?? '';
    const changed = `${text.slice(0, 2)}${text.charAt(2) === 'A' ? 'B' : 'A'}${text.slice(3)}`;
    const bad = [
      'limit=0',
      'limit=101',
      'limit=-1',
      'limit=abc',
      'limit=',
      'status=merged',
      'status=',
      'cursor=xyz',
      `cursor=${changed}`,
      'foo=1',
    ];
    for (const query of bad) {
      const res = await dl(m, cookie, `?${query}`);
      expectError(res, 400, 'bad_request');
      noSqlText(res.text);
    }
  });

  it('TC-R1-08-53 an empty queue', async () => {
    const w = world();
    const { m, cookie } = await pu4(w);

    const res = await dl(m, cookie);

    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      items: [],
      nextCursor: null,
      total: 0,
      drives: await readyDrives(w),
    });
  });

  it('TC-R1-08-54 one entry, with the current values and the decision', async () => {
    const w = world();
    const { c1, c2, e12 } = await e12World(w);
    const c3 = await w.candidate('C3');
    const c4 = await w.candidate('C4', { saved: false });
    const seeded = await w.staff('PU4');
    w.at(300);
    const e34 = await w.seedEntry(c3, c4, { status: 'not_duplicate', decidedBy: seeded });
    const m = await w.admin();
    const cookie = await w.staffLogin(m, seeded);

    const first = await dg(m, cookie, e12);
    const second = await dg(m, cookie, e34);

    expect(first.status).toBe(200);
    const body = first.body as EntryBody;
    expect(body).toMatchObject({
      id: e12,
      status: 'open',
      fields: { name: true, dateOfBirth: true, fatherName: true, motherName: true },
      decision: null,
      unlink: null,
    });
    for (const account of body.accounts) {
      expect(Object.keys(account).sort()).toStrictEqual(
        [
          'dateOfBirth',
          'fatherName',
          'motherName',
          'name',
          'registeredAt',
          'registrationNo',
        ].sort(),
      );
    }
    expect(
      body.accounts.map((account) => [
        account.name,
        account.dateOfBirth,
        account.fatherName,
        account.motherName,
      ]),
    ).toStrictEqual([
      ['ANANYA MONDAL', '2003-08-14', 'SUBRATA MONDAL', 'MITA MONDAL'],
      ['ANANYA MANDAL', '2003-08-14', 'SUBRATA MANDAL', 'MITA MONDAL'],
    ]);
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ unlink: null });
    expect((second.body as EntryBody).decision).toStrictEqual({
      decision: 'not_duplicate',
      reason: R1,
      decidedAt: iso(300),
      decidedBy: { name: 'MOUMITA SEN' },
    });
    for (const one of [c1, c2, c3, c4]) {
      for (const res of [first, second]) {
        expect(res.text).not.toContain(one.account.id);
        expect(res.text).not.toContain(one.mobile);
        expect(res.text).not.toContain('@example.test');
      }
    }
  });

  it('TC-R1-08-55 the entry ID of the path', async () => {
    const w = world();
    const { c1, e12 } = await e12World(w);
    const { m, cookie } = await pu4(w);

    expectError(await dg(m, cookie, randomUUID()), 404, 'duplicate_not_found');
    for (const id of ['abc', encodeURIComponent("1' OR '1'='1"), 'a'.repeat(37)]) {
      const res = await dg(m, cookie, id);
      expectError(res, 400, 'bad_request');
      noSqlText(res.text);
      expect(res.text).not.toContain('ANANYA');
    }
    const upper = await dg(m, cookie, e12.toUpperCase());
    expect(upper.status).toBe(200);
    expect((upper.body as EntryBody).id).toBe(e12);
    // The audit event has the stored (lower-case) ID, so a search by the entry ID finds it.
    const reads = await w.auditEvents('duplicate.read');
    expect(reads.map((row) => row.object_id)).toStrictEqual([e12]);
    const account = await dg(m, cookie, c1.account.id);
    expectError(account, 404, 'duplicate_not_found');
    noSqlText(account.text);
  });

  it('TC-R1-08-56 Bengali text in the answers', async () => {
    const w = world();
    const c8 = await w.candidate('C8');
    const c9 = await w.candidate('C9');
    await w.settle();
    const row = await w.entryOf(c8, c9);
    const { m, cookie } = await pu4(w);

    const list = await dl(m, cookie);
    const one = await dg(m, cookie, row?.id as string);

    for (const res of [list, one]) {
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    }
    const nfc = (text: string): Buffer => Buffer.from(text.normalize('NFC'), 'utf8');
    for (const name of ['অনন্যা মণ্ডল', 'অনন্যা মন্ডল']) {
      expect(Buffer.from(list.text, 'utf8').includes(nfc(name))).toBe(true);
      expect(Buffer.from(one.text, 'utf8').includes(nfc(name))).toBe(true);
    }
    for (const father of ['সুব্রত মণ্ডল', 'সূব্রত মন্ডল']) {
      expect(Buffer.from(one.text, 'utf8').includes(nfc(father))).toBe(true);
    }
  });

  it('TC-R1-08-57 a read changes no data and writes 1 audit event', async () => {
    const w = world();
    const { e12 } = await e12World(w);
    const seeded = await w.staff('PU4');
    const m = await w.admin();
    const cookie = await w.staffLogin(m, seeded);
    const row = await entryRow(w, e12);
    const before = await w.auditCounts();

    const list = await dl(m, cookie);
    const one = await dg(m, cookie, e12);

    expect([list.status, one.status]).toStrictEqual([200, 200]);
    expect(await w.auditCounts()).toStrictEqual({
      event: before.event + 2,
      change: before.change,
    });
    const listEvents = await w.auditEvents('duplicate.list_read');
    const readEvents = await w.auditEvents('duplicate.read');
    expect(listEvents).toHaveLength(1);
    expect(readEvents).toHaveLength(1);
    expectActor(listEvents[0] ?? {}, seeded.account, IPA, list);
    expectActor(readEvents[0] ?? {}, seeded.account, IPA, one);
    expect(readEvents[0]?.object_id).toBe(e12);
    expect(await entryRow(w, e12)).toStrictEqual(row);
  });

  it('TC-R1-08-32 an open entry stays open when the data changes', async () => {
    const w = world();
    const { c2, e12 } = await e12World(w);
    const { m, cookie } = await pu4(w);

    expect((await w.saveFather(c2, 'TAPAS GHOSH')).status).toBe(200);
    await w.settle();
    const res = await dg(m, cookie, e12);

    const entries = await w.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: e12, status: 'open' });
    expect(res.status).toBe(200);
    const accounts = (res.body as EntryBody).accounts;
    const ofC2 = accounts.find((account) => account.name === 'ANANYA MANDAL');
    expect(ofC2?.fatherName).toBe('TAPAS GHOSH');
  });

  it('TC-R1-08-42 a revoked grant stops the access at the next request', async () => {
    const w = world();
    const seeded = await w.staff('PU4');
    const sa1 = await w.staff('SA1');
    const m = await w.admin();
    const cookie = await w.staffLogin(m, seeded);
    const adminCookie = await w.staffLogin(m, sa1);
    expect((await dl(m, cookie)).status).toBe(200);
    const grantId = await w.central(async (c) => {
      const result = await c.query<{ id: string }>(
        'select id::text as id from public.staff_permission_grant where account_id = $1',
        [seeded.account.id],
      );
      return result.rows[0]?.id ?? '';
    });

    const revoke = await m.send('delete', `${STAFF}/${seeded.account.id}/permissions/${grantId}`, {
      cookie: adminCookie,
      body: { reason: 'The work is done' },
    });
    expect(revoke.status).toBe(204);
    expect(await w.auditEvents('staff.permission_revoke')).toHaveLength(1);
    const after = await dl(m, cookie);
    expectError(after, 403, 'forbidden');
  });

  it('TC-R1-08-43 (list, get) no cookie gives 401', async () => {
    const w = world();
    const { e12 } = await e12World(w);
    const m = await w.admin();
    const before = await w.auditCounts();

    expectError(await dl(m, undefined), 401, 'unauthorized');
    expectError(await dg(m, undefined, e12), 401, 'unauthorized');
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  it('TC-R1-08-47 (list, get) a caller without the permission gets 403', async () => {
    const w = world();
    const { e12 } = await e12World(w);
    const pu1 = await w.staff('PU1');
    const m = await w.admin();
    const cookie = await w.staffLogin(m, pu1);
    const before = await w.auditCounts();

    for (const res of [await dl(m, cookie), await dg(m, cookie, e12)]) {
      expect(res.status).toBe(403);
      expect(res.body).toStrictEqual({
        error: 'forbidden',
        requestId: res.headers['x-request-id'],
      });
    }
    expect(await w.auditCounts()).toStrictEqual(before);
  });
});
