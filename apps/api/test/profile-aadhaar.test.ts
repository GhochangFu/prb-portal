// The Aadhaar number of the profile (R1-12, Task 13): PUT /candidate/v1/profile/aadhaar. The
// number is stored encrypted with the active key; the answer has only the last 4 digits. The audit
// rows have the marker of the trigger, never the bytes or the number. A bad number gives 1 fixed
// answer. A retry with the same number makes no new encryption. 2 saves at the same time: 1 wins.
import { createDecipheriv, randomBytes } from 'node:crypto';
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { decryptAadhaar } from '@prb/profile';
import { MIGRATOR, withLogin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  P1,
  P2,
  eventsOf,
  expectError,
  expectNoSecret,
  records,
  type ApiApp,
  type Row,
} from './account-world.js';
import {
  AA1,
  AA2,
  AA3,
  ADDR1,
  EDU1,
  LANG1,
  PERS1,
  expectNoChange,
  secretTexts,
  spaced,
  useProfileWorld,
  type ProfileSection,
  type ProfileWorld,
} from './profile-world.js';
import { UUID_V4 } from './helpers.js';

const world = useProfileWorld();

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const SET = 'profile.aadhaar_set';
const REMOVE = 'profile.aadhaar_remove';
const MARKER = { redacted: true, changed: true };
const MARKER_SAME = { redacted: true, changed: false };
const ALL_SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'];

interface Started {
  c: ApiApp;
  id: string;
  cookie: string;
}

// The sections of FULL(A) before the Aadhaar, in this order (versions 1 to 4).
const STEPS: [ProfileSection, Record<string, unknown>][] = [
  ['personal', { ...PERS1 }],
  [
    'address',
    {
      permanent: ADDR1,
      confirmPermanentStateCode: ADDR1.stateCode,
      communicationSameAsPermanent: true,
      communication: null,
    },
  ],
  ['education', { items: EDU1 }],
  ['languages', { items: LANG1 }],
];

// A1 (or A2) with a session on a new app C and the first `sections` sections of STEPS. With
// aadhaar, also the Aadhaar number after them (FULL(A) when sections is 4).
async function start(
  w: ProfileWorld,
  options: { who?: 'a1' | 'a2'; sections?: number; aadhaar?: string } = {},
): Promise<Started> {
  const { who = 'a1', sections = 4, aadhaar } = options;
  const account = who === 'a1' ? await w.seedA1() : await w.seedA2();
  const c = await w.c();
  const cookie =
    who === 'a1' ? await w.login(c, '9876500001', P1) : await w.login(c, '9876500002', P2);
  for (const [index, [section, body]] of STEPS.slice(0, sections).entries()) {
    const res = await w.put(section, cookie, { version: index, ...body });
    expect(res.status, section).toBe(200);
  }
  if (aadhaar !== undefined) {
    const res = await w.put('aadhaar', cookie, { version: sections, aadhaar });
    expect(res.status, 'aadhaar').toBe(200);
  }
  return { c, id: account.id, cookie };
}

function aadhaar(
  w: ProfileWorld,
  cookie: string,
  version: number,
  value: unknown,
): Promise<request.Response> {
  return w.put('aadhaar', cookie, { version, aadhaar: value });
}

function versionOf(res: request.Response): number {
  return (res.body as { version: number }).version;
}

function aadhaarOf(res: request.Response): unknown {
  return (res.body as { aadhaar: unknown }).aadhaar;
}

function completeOf(res: request.Response): string[] {
  return (res.body as { completeSections: string[] }).completeSections;
}

// The stored bytes and key ID of the Aadhaar number of the account.
async function storedOf(
  w: ProfileWorld,
  id: string,
): Promise<{ bytes: Buffer | null; keyId: string | null }> {
  const row = await w.profileRow(id);
  return {
    bytes: (row?.aadhaar_ciphertext as Buffer | null | undefined) ?? null,
    keyId: (row?.aadhaar_key_id as string | null | undefined) ?? null,
  };
}

// The key of the key ID from the settings of the world (k1:<base64>,k2:<base64>).
function keyOf(w: ProfileWorld, keyId: string): Buffer {
  for (const item of (w.env.AADHAAR_ENC_KEYS ?? '').split(',')) {
    const [id, text] = item.split(':');
    if (id === keyId && text !== undefined) return Buffer.from(text, 'base64');
  }
  throw new Error('no key');
}

// The text of the request with the request ID of the answer.
function requestIdOf(res: request.Response): string {
  return res.headers['x-request-id'] as string;
}

// The audit_change row of the request.
async function changeOf(w: ProfileWorld, res: request.Response): Promise<Row> {
  const rows = (await w.auditChanges('candidate_profile')).filter(
    (row) => row.request_id === requestIdOf(res),
  );
  expect(rows).toHaveLength(1);
  return rows[0] ?? {};
}

// The row of audit_change without the columns that change at each run (the account ID and the
// times of the database clock): their random digits can hold any 4 digits.
function stableText(row: unknown): string {
  if (row === null || typeof row !== 'object') return JSON.stringify(row);
  const copy = { ...(row as Row) };
  delete copy.account_id;
  delete copy.created_at;
  delete copy.updated_at;
  return JSON.stringify(copy);
}

// Each value of a log line except time, as text.
function logValues(c: ApiApp): string[] {
  return records(c).flatMap((line) =>
    Object.entries(line)
      .filter(([key]) => key !== 'time')
      .map(([, value]) => (typeof value === 'string' ? value : JSON.stringify(value))),
  );
}

// True when a session of prb_app waits for a lock: the given number of sessions.
async function lockWaiters(w: ProfileWorld): Promise<number> {
  return w.central(async (client) => {
    const result = await client.query<{ n: number }>(
      "select count(*)::int as n from pg_stat_activity where datname = $1 and usename = 'prb_app' and wait_event_type = 'Lock'",
      [CENTRAL],
    );
    return result.rows[0]?.n ?? 0;
  });
}

async function waitForLockWaiters(w: ProfileWorld, count: number): Promise<void> {
  const end = Date.now() + 10_000;
  while ((await lockWaiters(w)) < count) {
    if (Date.now() > end) throw new Error('the requests do not wait for the row lock');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('the Aadhaar number of the profile', () => {
  it('TC-R1-12-53 stores the number encrypted and gives only the last 4 digits', async () => {
    const w = world();
    const { id, cookie } = await start(w);

    const res = await aadhaar(w, cookie, 4, '2341 2341 2346');
    expect(res.status).toBe(200);
    expect(versionOf(res)).toBe(5);
    expect(aadhaarOf(res)).toStrictEqual({ last4: '2346' });

    const facts = await w.central(async (client) => {
      const result = await client.query<{ length: number; key: string; a: number; b: number }>(
        "select octet_length(aadhaar_ciphertext)::int as length, aadhaar_key_id as key, position(convert_to($2, 'UTF8') in aadhaar_ciphertext)::int as a, position(convert_to($3, 'UTF8') in aadhaar_ciphertext)::int as b from candidate_profile where account_id = $1",
        [id, AA1, spaced(AA1)],
      );
      return result.rows[0];
    });
    expect(facts).toStrictEqual({ length: 40, key: 'k2', a: 0, b: 0 });

    const { bytes, keyId } = await storedOf(w, id);
    if (bytes === null || keyId === null) throw new Error('no stored number');
    expect(decryptAadhaar(w.ring(), id, { keyId, bytes })).toBe(AA1);
    // The test decrypts with node:crypto: IV 12 bytes, ciphertext 12 bytes, tag 16 bytes.
    const decipher = createDecipheriv('aes-256-gcm', keyOf(w, 'k2'), bytes.subarray(0, 12), {
      authTagLength: 16,
    });
    decipher.setAAD(Buffer.from(`aadhaar:v1:${id}:k2`, 'utf8'));
    decipher.setAuthTag(bytes.subarray(24));
    const plain = Buffer.concat([decipher.update(bytes.subarray(12, 24)), decipher.final()]);
    expect(plain.toString('utf8')).toBe(AA1);

    const events = await w.auditEvents(SET);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actor_role: 'candidate', actor_id: id, object_id: id });
    expect(events[0]?.old_value).toStrictEqual({ aadhaar: null });
    expect(events[0]?.new_value).toStrictEqual({ aadhaar: MARKER });
    const change = await changeOf(w, res);
    const secrets = await secretTexts(w);
    for (const value of [
      events[0]?.old_value,
      events[0]?.new_value,
      change.old_row,
      change.new_row,
    ]) {
      expectNoSecret(JSON.stringify(value), secrets);
      expect(stableText(value)).not.toMatch(/last4|2346/);
    }
  });

  it('TC-R1-12-54 refuses each bad number with the same answer', async () => {
    const w = world();
    const { c, id, cookie } = await start(w, { sections: 1 });
    const inputs = [
      '234123412347',
      '123412341234',
      '23412341234',
      '2341234123460',
      '',
      '   ',
      '2341234I2346',
      '২৩৪১২৩৪১২৩৪৬',
      '2341-2341-2346',
      '2341  2341 2346',
    ];
    const texts: string[] = [];

    await expectNoChange(w, id, async () => {
      // (a) to (j)
      for (const input of inputs) {
        const res = await aadhaar(w, cookie, 1, input);
        expect(res.status, `input ${String(inputs.indexOf(input))}`).toBe(422);
        expect(res.body).toStrictEqual({ error: 'aadhaar_invalid', requestId: requestIdOf(res) });
        expect(requestIdOf(res)).toMatch(UUID_V4);
        texts.push(res.text);
      }
      // (k) a JSON number.
      const k = await aadhaar(w, cookie, 1, 234123412346);
      expectError(k, 400, 'bad_request');
      texts.push(k.text);
    });

    // Each input, without its spaces and in 3 groups of 4: only the forms with a digit.
    const forms = [...inputs, '234123412346']
      .flatMap((input) => {
        const bare = input.replaceAll(' ', '');
        return [input, bare, bare.length === 12 ? spaced(bare) : bare];
      })
      .filter((form) => /[0-9০-৯]/.test(form));
    const audit = JSON.stringify([await w.auditEvents(), await w.auditChanges()]);
    const logs = logValues(c);
    forms.forEach((form, index) => {
      for (const text of texts) expect(text.includes(form), `answer ${String(index)}`).toBe(false);
      expect(audit.includes(form), `audit ${String(index)}`).toBe(false);
      for (const value of logs) expect(value.includes(form), `log ${String(index)}`).toBe(false);
    });
  });

  it('TC-R1-12-55 a new number replaces the old bytes', async () => {
    const w = world();
    const { id, cookie } = await start(w, { aadhaar: AA1 });
    const old = await storedOf(w, id);
    if (old.bytes === null) throw new Error('no stored number');
    const eventsBefore = (await w.auditEvents(SET)).length;

    // (a)
    const a = await aadhaar(w, cookie, 5, '9876 5432 1012');
    expect(a.status).toBe(200);
    expect(versionOf(a)).toBe(6);
    expect(aadhaarOf(a)).toStrictEqual({ last4: '1012' });
    const next = await storedOf(w, id);
    if (next.bytes === null || next.keyId === null) throw new Error('no stored number');
    expect(next.bytes.equals(old.bytes)).toBe(false);
    expect(decryptAadhaar(w.ring(), id, { keyId: next.keyId, bytes: next.bytes })).toBe(AA2);

    // No row of the profile and no text of the 2 audit tables holds the old bytes.
    const oldHex = old.bytes.toString('hex');
    const found = await w.central(async (client) => {
      const result = await client.query<{ profile: number; change: number; event: number }>(
        "select (select count(*) from candidate_profile where aadhaar_ciphertext = $1)::int as profile, (select count(*) from audit_change t where t::text like '%' || $2 || '%')::int as change, (select count(*) from audit_event t where t::text like '%' || $2 || '%')::int as event",
        [old.bytes, oldHex],
      );
      return result.rows[0];
    });
    expect(found).toStrictEqual({ profile: 0, change: 0, event: 0 });
    expectNoSecret(JSON.stringify(await w.auditChanges()), [oldHex, old.bytes.toString('base64')]);

    const events = (await w.auditEvents(SET)).slice(eventsBefore);
    expect(events).toHaveLength(1);
    expect(events[0]?.old_value).toStrictEqual({ aadhaar: MARKER });
    expect(events[0]?.new_value).toStrictEqual({ aadhaar: MARKER });

    // (b) A2 with the old number of A1: no uniqueness rule.
    const a2 = await start(w, { who: 'a2', sections: 1 });
    const b = await aadhaar(w, a2.cookie, 1, '2341 2341 2346');
    expect(b.status).toBe(200);
    expect(versionOf(b)).toBe(2);
    expect(aadhaarOf(b)).toStrictEqual({ last4: '2346' });
  });

  it('TC-R1-12-56 removes the number; a repeat writes nothing', async () => {
    const w = world();
    const { id, cookie } = await start(w, { aadhaar: AA1 });
    const before = await w.getProfile(cookie);
    expect(completeOf(before)).toStrictEqual(ALL_SECTIONS);

    // (a)
    const a = await aadhaar(w, cookie, 5, null);
    expect(a.status).toBe(200);
    expect(versionOf(a)).toBe(6);
    expect(aadhaarOf(a)).toBeNull();
    expect(completeOf(a)).toStrictEqual(completeOf(before));
    expect(await storedOf(w, id)).toStrictEqual({ bytes: null, keyId: null });
    const events = await w.auditEvents(REMOVE);
    expect(events).toHaveLength(1);
    expect(events[0]?.old_value).toStrictEqual({ aadhaar: MARKER });
    expect(events[0]?.new_value).toStrictEqual({ aadhaar: null });
    const change = (await changeOf(w, a)) as {
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    };
    expect(change.old_row.aadhaar_ciphertext).toStrictEqual(MARKER);
    expect(change.new_row.aadhaar_ciphertext).toBeNull();

    // (b)
    await expectNoChange(w, id, async () => {
      const b = await aadhaar(w, cookie, 6, null);
      expect(b.status).toBe(200);
      expect(versionOf(b)).toBe(6);
      expect(aadhaarOf(b)).toBeNull();
    });
  });

  it('TC-R1-12-57 the same number again makes no new encryption', async () => {
    const w = world();
    const { c, id, cookie } = await start(w, { aadhaar: AA1 });
    const stored = await storedOf(w, id);
    const unchanged = (): Record<string, unknown>[] =>
      eventsOf(c, 'profile_updated').filter((line) => line.result === 'unchanged');

    await expectNoChange(w, id, async () => {
      // (a) The same number with no spaces. (b) A retry with the old version.
      for (const [version, value] of [
        [5, AA1],
        [4, spaced(AA1)],
      ] as const) {
        const count = unchanged().length;
        const res = await aadhaar(w, cookie, version, value);
        expect(res.status).toBe(200);
        expect(versionOf(res)).toBe(5);
        expect(aadhaarOf(res)).toStrictEqual({ last4: '2346' });
        expect(await storedOf(w, id)).toStrictEqual(stored);
        expect(unchanged()).toHaveLength(count + 1);
        expect(unchanged().at(-1)).toStrictEqual(
          expect.objectContaining({
            accountId: id,
            section: 'aadhaar',
            result: 'unchanged',
            requestId: requestIdOf(res),
          }),
        );
      }
      // (c) The old version and another number.
      expectError(await aadhaar(w, cookie, 4, '9876 5432 1012'), 409, 'profile_changed');
    });
    expect(eventsOf(c, 'profile_conflict').at(-1)).toMatchObject({
      accountId: id,
      section: 'aadhaar',
    });
  });

  it('TC-R1-12-58 2 Aadhaar saves at the same time: 1 wins', async () => {
    const w = world();
    const { c, id, cookie } = await start(w, { sections: 1, aadhaar: AA1 });
    const eventsBefore = (await w.auditEvents(SET)).length;
    let current = AA1;

    for (let round = 0; round < 10; round += 1) {
      const version = (await w.profileRow(id))?.version as number;
      const numbers = [AA1, AA2, AA3].filter((value) => value !== current);
      // A held lock of the row: both requests read the row, then wait for the lock in their
      // write. So both use the same version, whatever the order of the requests.
      const holder = await w.pg.admin(CENTRAL);
      let answers: request.Response[];
      try {
        await holder.query('begin');
        await holder.query('select 1 from candidate_profile where account_id = $1 for update', [
          id,
        ]);
        const pending = Promise.all(numbers.map((value) => aadhaar(w, cookie, version, value)));
        await waitForLockWaiters(w, 2);
        await holder.query('commit');
        answers = await pending;
      } finally {
        await holder.end();
      }
      expect(answers.map((res) => res.status).sort(), `round ${String(round)}`).toStrictEqual([
        200, 409,
      ]);
      const index = answers.findIndex((res) => res.status === 200);
      const won = answers[index];
      const lost = answers[1 - index];
      if (won === undefined || lost === undefined) throw new Error('no 200 or no 409');
      expectError(lost, 409, 'profile_changed');
      const number = numbers[index] ?? '';
      const stored = await storedOf(w, id);
      if (stored.bytes === null || stored.keyId === null) throw new Error('no stored number');
      expect(decryptAadhaar(w.ring(), id, { keyId: stored.keyId, bytes: stored.bytes })).toBe(
        number,
      );
      const read = await w.getProfile(cookie);
      expect(aadhaarOf(read)).toStrictEqual({ last4: number.slice(-4) });
      expect((await w.auditEvents(SET)).length - eventsBefore).toBe(round + 1);
      current = number;
    }
    expect(eventsOf(c, 'profile_update_failed')).toEqual([]);
  });

  it('TC-R1-12-10 the audit rows have the marker, never the bytes', async () => {
    const w = world();
    const { id, cookie } = await start(w, { sections: 1 });

    // (a)
    const a = await aadhaar(w, cookie, 1, '2341 2341 2346');
    expect(a.status).toBe(200);
    const first = await storedOf(w, id);
    if (first.bytes === null) throw new Error('no stored number');
    const changeA = (await changeOf(w, a)) as {
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    };
    expect(changeA.old_row.aadhaar_ciphertext).toBeNull();
    expect(changeA.new_row.aadhaar_ciphertext).toStrictEqual(MARKER);
    expect(changeA.new_row.aadhaar_key_id).toBe('k2');

    // (b)
    const b = await w.put('personal', cookie, {
      version: 2,
      ...PERS1,
      fatherName: 'SUBRATA KUMAR MONDAL',
    });
    expect(b.status).toBe(200);
    const changeB = (await changeOf(w, b)) as {
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    };
    expect(changeB.old_row.aadhaar_ciphertext).toStrictEqual(MARKER_SAME);
    expect(changeB.new_row.aadhaar_ciphertext).toStrictEqual(MARKER_SAME);

    // (c) A change by SQL as prb_migrator.
    const before = (await w.auditChanges('candidate_profile')).length;
    const other = randomBytes(40);
    await withLogin(w.pg, MIGRATOR, CENTRAL, async (client) => {
      await client.query('begin');
      await client.query(
        "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
      );
      await client.query(
        'update public.candidate_profile set aadhaar_ciphertext = $1 where account_id = $2::uuid',
        [other, id],
      );
      await client.query('commit');
    });
    const changes = (await w.auditChanges('candidate_profile')).slice(before);
    expect(changes).toHaveLength(1);
    const changeC = changes[0] as {
      db_user: string;
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    };
    expect(changeC.db_user).toBe('prb_migrator');
    expect(changeC.old_row.aadhaar_ciphertext).toStrictEqual(MARKER);
    expect(changeC.new_row.aadhaar_ciphertext).toStrictEqual(MARKER);

    const secrets = [
      ...(await secretTexts(w)),
      first.bytes.toString('hex'),
      first.bytes.toString('base64'),
    ];
    expectNoSecret(JSON.stringify([await w.auditEvents(), await w.auditChanges()]), secrets);
    await w.pg.link();
    for (const table of TABLES) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
      expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
    }
  });

  it('TC-R1-12-25 the full profile gives the last 4 digits and no secret', async () => {
    const w = world();
    const { cookie } = await start(w, { aadhaar: AA1 });

    const res = await w.getProfile(cookie);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      version: 5,
      personal: { name: 'ANANYA MONDAL', dateOfBirth: '2003-08-14', ...PERS1 },
      contact: { mobile: '9876500001', email: 'ananya@example.test' },
      aadhaar: { last4: '2346' },
      // R1-93: the locked state of permanent residence (the state of the address).
      permanentState: { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true },
      address: {
        permanent: {
          state: { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true },
          line: ADDR1.line,
          district: {
            code: 'TD1',
            nameEn: 'Paschim Bardhaman',
            nameBn: 'পশ্চিম বর্ধমান',
            active: true,
          },
          districtName: null,
          subdivision: {
            code: 'TS11',
            nameEn: 'Asansol Sadar',
            nameBn: 'আসানসোল সদর',
            active: true,
          },
          policeStation: {
            code: 'TP111',
            nameEn: 'Asansol (North)',
            nameBn: 'আসানসোল (উত্তর)',
            active: true,
          },
          policeStationName: null,
          postOffice: ADDR1.postOffice,
          pinCode: ADDR1.pinCode,
          railwayStation: ADDR1.railwayStation,
        },
        communicationSameAsPermanent: true,
        communication: null,
      },
      education: EDU1,
      languages: LANG1,
      completeSections: ALL_SECTIONS,
      pendingSections: [],
    });
    const headers = JSON.stringify(res.headers);
    const secrets = await secretTexts(w);
    expectNoSecret(res.text, secrets);
    expectNoSecret(headers, secrets);
    expect(res.text).not.toMatch(/cipher|keyId/i);
    expect(res.text).not.toMatch(/commissionerate/i);
    // No key ID: the body and the headers have no text k1 or k2. The ETag is a hash of the body,
    // and its random letters can hold k1 or k2: it is not read.
    expect(res.text).not.toMatch(/k1|k2/);
    const fixed = Object.entries(res.headers as Record<string, unknown>).filter(
      ([name]) => name !== 'etag',
    );
    expect(fixed.map(([name]) => name)).toContain('cache-control');
    expect(JSON.stringify(fixed)).not.toMatch(/k1|k2/);
  });
});
