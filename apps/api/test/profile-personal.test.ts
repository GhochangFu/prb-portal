// The personal details of the profile (R1-12, Task 10): PUT /candidate/v1/profile/personal. The
// first save makes the row, the names keep their spelling (NFC), the value lists, the strict body,
// the version (409 profile_changed) and the retry with the same values (no write).
import { findAccountById } from '@prb/accounts';
import { checkAuditChain, openDatabase, parseConnectionUrl, type AuditTable } from '@prb/audit';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { IPA, ORIGIN, P1, P2, UA, eventsOf, expectError, type ApiApp } from './account-world.js';
import {
  PERS1,
  PROFILE,
  expectFieldErrors,
  expectNoChange,
  useProfileWorld,
  type ProfileWorld,
} from './profile-world.js';
import { untilRowWait, withMigrator, withRepeatableRead } from './profile-locks.js';

const world = useProfileWorld();

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const ACTION = 'profile.personal_update';
const LIMIT = 16384;

// The round numbers of TC-R1-12-38 in English words.
const WORDS = [
  'ONE',
  'TWO',
  'THREE',
  'FOUR',
  'FIVE',
  'SIX',
  'SEVEN',
  'EIGHT',
  'NINE',
  'TEN',
  'ELEVEN',
  'TWELVE',
  'THIRTEEN',
  'FOURTEEN',
  'FIFTEEN',
  'SIXTEEN',
  'SEVENTEEN',
  'EIGHTEEN',
  'NINETEEN',
  'TWENTY',
];

interface Started {
  c: ApiApp;
  id: string;
  cookie: string;
}

// A1 (or A2) with a session K1 (or K2) on a new app C.
async function start(w: ProfileWorld, who: 'a1' | 'a2' = 'a1'): Promise<Started> {
  const account = who === 'a1' ? await w.seedA1() : await w.seedA2();
  const c = await w.c();
  const cookie =
    who === 'a1' ? await w.login(c, '9876500001', P1) : await w.login(c, '9876500002', P2);
  return { c, id: account.id, cookie };
}

// PUT personal with PERS1, the version and the changes.
function personal(
  w: ProfileWorld,
  cookie: string,
  version: unknown,
  changes: Record<string, unknown> = {},
): Promise<request.Response> {
  return w.put('personal', cookie, { version, ...PERS1, ...changes });
}

// The version of the answer.
function versionOf(res: request.Response): number {
  return (res.body as { version: number }).version;
}

function personalOf(res: request.Response): Record<string, unknown> {
  return (res.body as { personal: Record<string, unknown> }).personal;
}

// The stored text of a column of the profile row, as bytes.
async function storedBytes(w: ProfileWorld, id: string, column: string): Promise<Buffer> {
  const row = await w.profileRow(id);
  return Buffer.from(String(row?.[column]), 'utf8');
}

// A JSON body of exactly `bytes` bytes, filled with white space.
function jsonOf(body: unknown, bytes: number): string {
  const text = JSON.stringify(body);
  expect(Buffer.byteLength(text)).toBeLessThan(bytes);
  const filled = `${text}${' '.repeat(bytes - Buffer.byteLength(text))}`;
  expect(Buffer.byteLength(filled)).toBe(bytes);
  return filled;
}

// PUT personal with a raw body text and a content type.
function putRaw(
  c: ApiApp,
  cookie: string,
  text: string,
  contentType: string,
): Promise<request.Response> {
  return request(c.server)
    .put(`${PROFILE}/personal`)
    .set('X-Forwarded-For', IPA)
    .set('User-Agent', UA)
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .set('Content-Type', contentType)
    .send(text);
}

describe('the personal details of the profile', () => {
  it('TC-R1-12-30 the first save makes the row, 1 audit event and 1 log line', async () => {
    const w = world();
    const { c, id, cookie } = await start(w);
    expect(await w.profileRow(id)).toBeUndefined();

    const res = await w.put('personal', cookie, {
      version: 0,
      fatherName: ' Subrata  Mondal ',
      motherName: 'Mita Mondal',
      gender: 'female',
      category: 'OBC',
      maritalStatus: 'unmarried',
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
      obcCommunity: 'kurmi',
    });
    expect(res.status).toBe(200);
    expect(versionOf(res)).toBe(1);
    expect(personalOf(res)).toStrictEqual({
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      gender: 'female',
      category: 'OBC',
      maritalStatus: 'unmarried',
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
      obcCommunity: 'kurmi',
    });
    expect((res.body as { completeSections: string[] }).completeSections).toStrictEqual([
      'personal',
      'contact',
    ]);

    const rows = await w.central(async (client) => {
      const result = await client.query<{ n: number }>(
        'select count(*)::int as n from candidate_profile where account_id = $1',
        [id],
      );
      return result.rows[0]?.n;
    });
    expect(rows).toBe(1);

    const events = await w.auditEvents(ACTION);
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expect(event).toMatchObject({
      action: ACTION,
      actor_role: 'candidate',
      actor_id: id,
      object_type: 'candidate_profile',
      object_id: id,
      ip: IPA,
      device: UA,
    });
    expect(event.old_value).toStrictEqual({
      fatherName: null,
      motherName: null,
      gender: null,
      category: null,
      maritalStatus: null,
      obcCommunity: null,
    });
    expect(event.new_value).toStrictEqual({
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      gender: 'female',
      category: 'OBC',
      maritalStatus: 'unmarried',
      obcCommunity: 'kurmi',
    });
    const changes = await w.auditChanges('candidate_profile');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ operation: 'INSERT', request_id: event.request_id });

    const lines = eventsOf(c, 'profile_updated');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: id,
      section: 'personal',
      result: 'changed',
      requestId: res.headers['x-request-id'],
    });

    await w.pg.link();
    for (const table of TABLES) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
      expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
    }
  });

  it('TC-R1-12-31 stores a Bengali name in NFC and refuses a mixed script', async () => {
    const w = world();
    const { id, cookie } = await start(w);
    expect((await personal(w, cookie, 0)).status).toBe(200);

    // (a) শোভন বসু with U+09CB written as U+09C7 U+09BE (NFD).
    const nfc = 'শোভন বসু';
    const nfd = nfc.normalize('NFD');
    expect(nfd).not.toBe(nfc);
    expect(nfc).toContain('ো');
    const a = await personal(w, cookie, 1, { fatherName: nfd, motherName: 'মিতা মণ্ডল' });
    expect(a.status).toBe(200);
    expect(versionOf(a)).toBe(2);
    expect(Buffer.from(String(personalOf(a).fatherName), 'utf8')).toEqual(Buffer.from(nfc, 'utf8'));
    expect(await storedBytes(w, id, 'father_name')).toEqual(Buffer.from(nfc, 'utf8'));
    expect(Buffer.from(String(personalOf(a).motherName), 'utf8')).toEqual(
      Buffer.from('মিতা মণ্ডল', 'utf8'),
    );
    expect(await storedBytes(w, id, 'mother_name')).toEqual(Buffer.from('মিতা মণ্ডল', 'utf8'));

    await expectNoChange(w, id, async () => {
      // (b) Latin letters and Bengali script in 1 name.
      const b = await personal(w, cookie, 2, { fatherName: 'SUBRATA মণ্ডল' });
      expectFieldErrors(b, [{ path: 'fatherName', code: 'name_mixed_script' }]);
      // (c) A digit.
      const c = await personal(w, cookie, 2, { fatherName: 'SUBRATA 2' });
      expectFieldErrors(c, [{ path: 'fatherName', code: 'name_invalid' }]);
    });

    // (d) U+200C after স্.
    const withZwnj = 'সুস্‌মিতা';
    const d = await personal(w, cookie, 2, { motherName: withZwnj });
    expect(d.status).toBe(200);
    expect(versionOf(d)).toBe(3);
    expect(personalOf(d).motherName).toBe(withZwnj);
    expect(await storedBytes(w, id, 'mother_name')).toEqual(Buffer.from(withZwnj, 'utf8'));
  });

  it('TC-R1-12-32 keeps each spelling as given', async () => {
    const w = world();
    const { id, cookie } = await start(w, 'a2');
    expect((await personal(w, cookie, 0, { gender: 'male', category: 'UR' })).status).toBe(200);
    const put = (version: number, fatherName: string) =>
      personal(w, cookie, version, { gender: 'male', category: 'UR', fatherName });

    const a = await put(1, 'Sk. Rahaman');
    expect(a.status).toBe(200);
    expect(personalOf(a).fatherName).toBe('SK. RAHAMAN');
    expect(versionOf(a)).toBe(2);

    await expectNoChange(w, id, async () => {
      const b = await put(2, '  sk.   rahaman  ');
      expect(b.status).toBe(200);
      expect(personalOf(b).fatherName).toBe('SK. RAHAMAN');
      expect(versionOf(b)).toBe(2);
    });

    const c = await put(2, 'Shaikh Rahman');
    expect(c.status).toBe(200);
    expect(personalOf(c).fatherName).toBe('SHAIKH RAHMAN');
    expect(versionOf(c)).toBe(3);

    const d = await put(3, "O'Brien-Das");
    expect(d.status).toBe(200);
    expect(personalOf(d).fatherName).toBe("O'BRIEN-DAS");
    expect(versionOf(d)).toBe(4);
    expect((await w.profileRow(id))?.father_name).toBe("O'BRIEN-DAS");
  });

  it('TC-R1-12-33 the length limits of a name', async () => {
    const w = world();
    const { id, cookie } = await start(w);
    expect((await personal(w, cookie, 0)).status).toBe(200);
    let version = 1;
    const accepted = async (fatherName: string): Promise<void> => {
      const res = await personal(w, cookie, version, { fatherName });
      expect(res.status).toBe(200);
      version = versionOf(res);
    };
    // 100 code points of Bengali text: a letter and a vowel sign, 50 times.
    const bengali100 = 'কা'.repeat(50);
    expect(Array.from(bengali100)).toHaveLength(100);

    // (a), (b), (f).
    await accepted('A');
    await accepted('A'.repeat(100));
    await accepted(bengali100);
    expect(version).toBe(4);

    await expectNoChange(w, id, async () => {
      // (c), (g).
      for (const fatherName of ['A'.repeat(101), `${bengali100}ক`]) {
        const res = await personal(w, cookie, version, { fatherName });
        expectFieldErrors(res, [{ path: 'fatherName', code: 'too_long' }]);
      }
      // (d), (e).
      for (const fatherName of ['', '   ']) {
        const res = await personal(w, cookie, version, { fatherName });
        expectFieldErrors(res, [{ path: 'fatherName', code: 'required' }]);
      }
      // (h).
      const res = await personal(w, cookie, version, { fatherName: null });
      expectError(res, 400, 'bad_request');
    });
  });

  it('TC-R1-12-34 refuses a value outside the lists', async () => {
    const w = world();
    const { id, cookie } = await start(w);
    expect((await personal(w, cookie, 0)).status).toBe(200);

    await expectNoChange(w, id, async () => {
      expectFieldErrors(await personal(w, cookie, 1, { gender: 'other' }), [
        { path: 'gender', code: 'value_not_allowed' },
      ]);
      // (b), (c), (f), (g): the old sub-categories and a code in small letters.
      for (const category of ['OBC-C', 'obc', 'OBC-A', 'OBC-B']) {
        expectFieldErrors(await personal(w, cookie, 1, { category }), [
          { path: 'category', code: 'value_not_allowed' },
        ]);
      }
      expectFieldErrors(await personal(w, cookie, 1, { category: '' }), [
        { path: 'category', code: 'required' },
      ]);
    });

    const e = await personal(w, cookie, 1, { gender: 'transgender', category: 'SC' });
    expect(e.status).toBe(200);
    expect(versionOf(e)).toBe(2);
    expect(personalOf(e)).toMatchObject({ gender: 'transgender', category: 'SC' });

    // (h) EWS is in the list.
    const h = await personal(w, cookie, 2, { gender: 'transgender', category: 'EWS' });
    expect(h.status).toBe(200);
    expect(versionOf(h)).toBe(3);
    expect(personalOf(h)).toMatchObject({ category: 'EWS' });
  });

  it('TC-R1-12-35 refuses each unknown key, a bad version and a body that is too large', async () => {
    const w = world();
    const { c, id, cookie } = await start(w);
    expect((await personal(w, cookie, 0)).status).toBe(200);
    const db = openDatabase<unknown>(parseConnectionUrl(w.pg.appUrl), 1);
    try {
      const accountBefore = await findAccountById(db, id);
      expect(accountBefore).toBeDefined();

      await expectNoChange(w, id, async () => {
        // (a) to (e): 1 extra key. R1-152: the name and the date of birth are keys of the form now.
        const extras: Record<string, unknown>[] = [
          { registrationNo: 'WBPRB26R0000009' },
          { updatedAt: '2026-12-09' },
          { mobile: '9876500004' },
          { email: 'x@example.test' },
          { aadhaar: '234123412346' },
        ];
        for (const extra of extras) {
          expectError(await personal(w, cookie, 1, extra), 400, 'bad_request');
        }
        // (f) no version, (g) version -1, (h) version "1".
        expectError(await w.put('personal', cookie, { ...PERS1 }), 400, 'bad_request');
        expectError(await personal(w, cookie, -1), 400, 'bad_request');
        expectError(await personal(w, cookie, '1'), 400, 'bad_request');
        // (i) Content-Type text/plain.
        const plain = await putRaw(
          c,
          cookie,
          JSON.stringify({ version: 1, ...PERS1 }),
          'text/plain',
        );
        expectError(plain, 400, 'bad_request');
        // (j) 16385 bytes.
        const big = jsonOf({ version: 1, ...PERS1, motherName: 'MITA ROY' }, LIMIT + 1);
        expectError(await putRaw(c, cookie, big, 'application/json'), 413, 'payload_too_large');
      });
      expect(await findAccountById(db, id)).toStrictEqual(accountBefore);

      // (k) exactly 16384 bytes.
      const fit = jsonOf({ version: 1, ...PERS1, motherName: 'MITA ROY' }, LIMIT);
      const k = await putRaw(c, cookie, fit, 'application/json');
      expect(k.status).toBe(200);
      expect(versionOf(k)).toBe(2);
      expect(personalOf(k).motherName).toBe('MITA ROY');
    } finally {
      await db.destroy();
    }
  });

  it('TC-R1-12-38 2 saves at the same time: 1 wins, 1 gets 409', async () => {
    const w = world();
    const { id, cookie } = await start(w);
    expect((await personal(w, cookie, 0)).status).toBe(200);
    const start0 = (await w.profileRow(id))?.version as number;
    const eventsBefore = (await w.auditEvents(ACTION)).length;

    let version = start0;
    for (const word of WORDS) {
      const names = [`FATHER A ${word}`, `FATHER B ${word}`];
      const answers = await Promise.all(
        names.map((fatherName) => personal(w, cookie, version, { fatherName })),
      );
      expect(answers.map((res) => res.status).sort()).toStrictEqual([200, 409]);
      const won = answers.find((res) => res.status === 200);
      const lost = answers.find((res) => res.status === 409);
      if (won === undefined || lost === undefined) throw new Error('no 200 or no 409');
      expectError(lost, 409, 'profile_changed');
      expect(versionOf(won)).toBe(version + 1);
      const row = await w.profileRow(id);
      expect(row?.father_name).toBe(personalOf(won).fatherName);
      version += 1;
    }
    expect((await w.auditEvents(ACTION)).length - eventsBefore).toBe(20);
    expect((await w.profileRow(id))?.version).toBe(start0 + 20);
  });

  it('TC-R1-12-39 2 first saves at the same time make 1 row', async () => {
    const w = world();
    const { id, cookie } = await start(w, 'a2');
    const answers = await Promise.all([
      personal(w, cookie, 0),
      personal(w, cookie, 0, { fatherName: 'ABDUL KARIM' }),
    ]);
    expect(answers.map((res) => res.status).sort()).toStrictEqual([200, 409]);
    const won = answers.find((res) => res.status === 200);
    const lost = answers.find((res) => res.status === 409);
    if (won === undefined || lost === undefined) throw new Error('no 200 or no 409');
    expect(versionOf(won)).toBe(1);
    expectError(lost, 409, 'profile_changed');

    const rows = await w.central(async (client) => {
      const result = await client.query<{ n: number }>(
        'select count(*)::int as n from candidate_profile where account_id = $1',
        [id],
      );
      return result.rows[0]?.n;
    });
    expect(rows).toBe(1);
    expect(await w.auditEvents(ACTION)).toHaveLength(1);
    const changes = await w.auditChanges('candidate_profile');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ operation: 'INSERT' });
  });

  it('TC-R1-12-41 a repeated save writes nothing', async () => {
    const w = world();
    const { c, id, cookie } = await start(w);

    // (a)
    const a = await personal(w, cookie, 0);
    expect(a.status).toBe(200);
    expect(versionOf(a)).toBe(1);
    const updatedAt = (await w.profileRow(id))?.updated_at;
    const unchanged = (): number =>
      eventsOf(c, 'profile_updated').filter((line) => line.result === 'unchanged').length;

    await expectNoChange(w, id, async () => {
      // (b) the same request again.
      const b = await personal(w, cookie, 0);
      expect(b.status).toBe(200);
      expect(b.body).toStrictEqual(a.body);
      expect(unchanged()).toBe(1);
      const line = eventsOf(c, 'profile_updated').at(-1);
      expect(line).toMatchObject({
        accountId: id,
        section: 'personal',
        result: 'unchanged',
        requestId: b.headers['x-request-id'],
      });
      // (c) version 1 and the same values.
      const cc = await personal(w, cookie, 1);
      expect(cc.status).toBe(200);
      expect(versionOf(cc)).toBe(1);
      // (d) version 0 and another value.
      const d = await personal(w, cookie, 0, { fatherName: 'SUBRATA KUMAR MONDAL' });
      expectError(d, 409, 'profile_changed');
    });
    expect((await w.profileRow(id))?.updated_at).toStrictEqual(updatedAt);
    expect(eventsOf(c, 'profile_conflict')).toHaveLength(1);
  });

  it('TC-R1-12-38 (repeatable read) a save that loses the version gives 409, not 500', async () => {
    const w = world();
    const { id, cookie } = await start(w);
    expect((await personal(w, cookie, 0)).status).toBe(200);

    await withRepeatableRead(w, async () => {
      // A new app: its pool opens connections with the default of the role.
      const c = await w.c();
      const res = await withMigrator(w, async (holder) => {
        await holder.query('begin');
        await holder.query('select 1 from candidate_profile where account_id = $1 for update', [
          id,
        ]);
        const saving = personal(w, cookie, 1, { fatherName: 'FATHER A ONE' });
        await untilRowWait(w);
        // Another change wins: the version moves while the save waits for the row.
        await holder.query(
          "update candidate_profile set father_name = 'FATHER B ONE', version = version + 1, updated_at = now() where account_id = $1",
          [id],
        );
        await holder.query('commit');
        return saving;
      });
      expectError(res, 409, 'profile_changed');
      expect(await w.profileRow(id)).toMatchObject({ version: 2, father_name: 'FATHER B ONE' });
      expect(await w.auditEvents(ACTION)).toHaveLength(1);
      expect(eventsOf(c, 'profile_update_failed')).toEqual([]);
      expect(eventsOf(c, 'profile_conflict')).toHaveLength(1);
    });
  });
});
