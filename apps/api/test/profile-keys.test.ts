// The Aadhaar keys of the profile (R1-12, Task 14; owner answer Q11 B): a number encrypted with an
// old key still decrypts after a key change while the old key is in the ring; a number with a key
// that is not in the ring, a copied ciphertext and a changed ciphertext give 200 with the flag
// { unreadable: true } and no digit. Each such read gives exactly 1 log line aadhaar_decrypt_failed
// with the account ID, the stored key ID and the request ID only.
import type pg from 'pg';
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
} from './account-world.js';
import { bad } from './profile-bad.js';
import {
  AA2,
  ADDR1,
  EDU1,
  LANG1,
  PERS1,
  expectNoChange,
  baseFieldNames,
  logValues,
  secretTexts,
  useProfileWorld,
  type ProfileWorld,
} from './profile-world.js';
import { withMigrator } from './profile-locks.js';

const world = useProfileWorld();

const EVENT = 'aadhaar_decrypt_failed';
const MARKER_KEYS = ['changed', 'redacted'];

// The key texts KEY1 and KEY2 of the settings of the world (k1:<KEY1>,k2:<KEY2>).
function keyTexts(w: ProfileWorld): { key1: string; key2: string } {
  const texts = new Map(
    (w.env.AADHAAR_ENC_KEYS ?? '').split(',').map((item) => item.split(':') as [string, string]),
  );
  const key1 = texts.get('k1');
  const key2 = texts.get('k2');
  if (key1 === undefined || key2 === undefined) throw new Error('no key k1 or k2');
  return { key1, key2 };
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

function aadhaarOf(res: request.Response): unknown {
  return (res.body as { aadhaar: unknown }).aadhaar;
}

function requestIdOf(res: request.Response): string {
  return res.headers['x-request-id'] as string;
}

// Runs fn as prb_migrator in 1 transaction with prb.actor_id dba-test and prb.reason
// test.
async function asMigrator(
  w: ProfileWorld,
  fn: (client: pg.Client) => Promise<unknown>,
): Promise<void> {
  await withMigrator(w, async (client) => {
    await client.query('begin');
    await client.query(
      "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
    );
    await fn(client);
    await client.query('commit');
  });
}

// The pino level of error: no line has a higher level.
const LEVEL_ERROR = 50;

// The 5 complete sections of FULL(A).
const ALL_SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'];

// The app wrote exactly 1 line aadhaar_decrypt_failed for the request, with the keys event,
// accountId, keyId, requestId and the base fields only (`base`: the names from a login line of
// R1-06). No line profile_read_failed for the request, and no line of the app has a level above
// error.
function expectDecryptLine(
  c: ApiApp,
  base: readonly string[],
  res: request.Response,
  expected: { accountId: string; keyId: string },
): void {
  const lines = eventsOf(c, EVENT).filter((line) => line.requestId === requestIdOf(res));
  expect(lines).toHaveLength(1);
  const line = lines[0] ?? {};
  expect(Object.keys(line).sort()).toStrictEqual(
    [...new Set([...base, 'event', 'accountId', 'keyId', 'requestId'])].sort(),
  );
  expect(line).toMatchObject({ event: EVENT, ...expected, requestId: requestIdOf(res) });
  expect(
    eventsOf(c, 'profile_read_failed').filter((item) => item.requestId === requestIdOf(res)),
  ).toEqual([]);
  for (const item of records(c)) expect(Number(item.level)).toBeLessThanOrEqual(LEVEL_ERROR);
}

// The answer is 200 with aadhaar exactly { unreadable: true }, and the log line of
// expectDecryptLine.
function expectUnreadable(
  c: ApiApp,
  base: readonly string[],
  res: request.Response,
  expected: { accountId: string; keyId: string },
): void {
  expect(res.status).toBe(200);
  expect(aadhaarOf(res)).toStrictEqual({ unreadable: true });
  expect(res.text).not.toContain('last4');
  expectDecryptLine(c, base, res, expected);
}

// The other sections of FULL(A) are in the answer.
function expectFullSections(res: request.Response): void {
  const body = res.body as {
    version: number;
    personal: Record<string, unknown>;
    address: { permanent: Record<string, unknown> };
    education: unknown;
    languages: unknown;
    completeSections: string[];
  };
  expect(body.version).toBe(5);
  expect(body.personal).toMatchObject(PERS1);
  expect(body.address.permanent.line).toBe(ADDR1.line);
  expect(body.education).toStrictEqual(EDU1);
  expect(body.languages).toStrictEqual(LANG1);
  expect(body.completeSections).toStrictEqual(ALL_SECTIONS);
}

describe('the Aadhaar keys of the profile', () => {
  it('TC-R1-12-59 an old key ID decrypts after a key change; a missing key gives the flag', async () => {
    const w = world();
    const { key1, key2 } = keyTexts(w);
    const a1 = await w.seedA1();
    const a2 = await w.seedA2();

    // (a) C with k1 only, active k1.
    w.configure({ AADHAAR_ENC_KEYS: `k1:${key1}`, AADHAAR_ENC_ACTIVE_KEY_ID: 'k1' });
    const c1 = await w.c();
    const k1 = await w.login(c1, '9876500001', P1);
    const k2 = await w.login(c1, '9876500002', P2);
    for (const cookie of [k1, k2]) {
      expect((await w.put('personal', cookie, { version: 0, ...PERS1 })).status).toBe(200);
    }
    expect((await w.put('aadhaar', k1, { version: 1, aadhaar: '2341 2341 2346' })).status).toBe(
      200,
    );
    expect((await w.put('aadhaar', k2, { version: 1, aadhaar: '9876 5432 1012' })).status).toBe(
      200,
    );
    const first = await storedOf(w, a1.id);
    expect(first.keyId).toBe('k1');
    expect((await storedOf(w, a2.id)).keyId).toBe('k1');

    // (b) C with k1 and k2, active k2.
    w.configure({ AADHAAR_ENC_KEYS: `k1:${key1},k2:${key2}`, AADHAAR_ENC_ACTIVE_KEY_ID: 'k2' });
    const c2 = await w.c();
    const read = await w.getProfile(k1);
    expect(read.status).toBe(200);
    expect(aadhaarOf(read)).toStrictEqual({ last4: '2346' });
    expect(await storedOf(w, a1.id)).toStrictEqual(first);
    const personal = await w.put('personal', k1, {
      version: 2,
      ...PERS1,
      fatherName: 'SUBRATA KUMAR MONDAL',
    });
    expect(personal.status).toBe(200);
    expect(await storedOf(w, a1.id)).toStrictEqual(first);
    const changed = await w.put('aadhaar', k1, { version: 3, aadhaar: AA2 });
    expect(changed.status).toBe(200);
    expect((await storedOf(w, a1.id)).keyId).toBe('k2');

    // (c) C with k2 only, active k2.
    w.configure({ AADHAAR_ENC_KEYS: `k2:${key2}`, AADHAAR_ENC_ACTIVE_KEY_ID: 'k2' });
    const c3 = await w.c();
    const own = await w.getProfile(k1);
    expect(own.status).toBe(200);
    expect(aadhaarOf(own)).toStrictEqual({ last4: '1012' });
    const storedA2 = await storedOf(w, a2.id);
    const lost = await w.getProfile(k2);
    expectUnreadable(c3, baseFieldNames(c1), lost, { accountId: a2.id, keyId: 'k1' });
    const lostBody = lost.body as { version: number; personal: Record<string, unknown> };
    expect(lostBody.personal).toMatchObject(PERS1);
    expect(lostBody.version).toBe(2);
    expect(eventsOf(c3, EVENT)).toHaveLength(1);
    expect(await storedOf(w, a2.id)).toStrictEqual(storedA2);
    expect(storedA2.keyId).toBe('k1');

    // No log line of the 3 apps holds a key.
    const values = logValues([c1, c2, c3]);
    for (const value of values) expectNoSecret(value, [key1, key2]);
  });

  it('TC-R1-12-60 a copied or changed ciphertext gives the flag and no digit', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const a2 = await w.seedA2();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500002', P2);
    await w.full(k1);
    await w.full(k2, AA2);
    const auditBefore = (await w.auditChanges('candidate_profile')).length;
    const secrets = await secretTexts(w);
    const answers: request.Response[] = [];

    // A GET writes no row: the row and the audit counts are the same.
    const read = async (account: string, cookie: string): Promise<request.Response> => {
      let res: request.Response | undefined;
      await expectNoChange(w, account, async () => {
        res = await w.getProfile(cookie);
      });
      if (res === undefined) throw new Error('no answer');
      answers.push(res);
      expectFullSections(res);
      return res;
    };

    // (a) The bytes and the key ID of u1 in the row of u2.
    const source = await storedOf(w, a1.id);
    if (source.bytes === null) throw new Error('no stored number');
    await bad(w, 'copy', a2.id, a1.id);
    const a = await read(a2.id, k2);
    expectUnreadable(c, baseFieldNames(c), a, { accountId: a2.id, keyId: 'k2' });

    // (b) 1 bit of the last byte (byte 39) of u1 changes.
    const flipped = Buffer.from(source.bytes);
    flipped[flipped.length - 1] = (flipped.at(-1) ?? 0) ^ 1;
    expect(flipped).toHaveLength(40);
    await asMigrator(w, (client) =>
      client.query(
        'update public.candidate_profile set aadhaar_ciphertext = $1 where account_id = $2::uuid',
        [flipped, a1.id],
      ),
    );
    const b = await read(a1.id, k1);
    expectUnreadable(c, baseFieldNames(c), b, { accountId: a1.id, keyId: 'k2' });

    // (c) The key ID of u1 is k9.
    await bad(w, 'k9', a1.id);
    const cc = await read(a1.id, k1);
    expectUnreadable(c, baseFieldNames(c), cc, { accountId: a1.id, keyId: 'k9' });

    expect(eventsOf(c, EVENT)).toHaveLength(3);
    for (const res of answers) {
      expect(res.text).not.toContain('2346');
      expectNoSecret(res.text, secrets);
    }

    // The 3 SQL changes wrote 3 audit_change rows with the marker of the trigger only.
    const changes = (await w.auditChanges('candidate_profile')).slice(auditBefore);
    expect(changes).toHaveLength(3);
    for (const change of changes) {
      expect(change.db_user).toBe('prb_migrator');
      for (const side of [change.old_row, change.new_row] as Record<string, unknown>[]) {
        const marker = side.aadhaar_ciphertext as Record<string, unknown>;
        expect(Object.keys(marker).sort()).toStrictEqual(MARKER_KEYS);
        expect(marker.redacted).toBe(true);
      }
    }
    expectNoSecret(JSON.stringify(changes), [
      ...secrets,
      flipped.toString('hex'),
      flipped.toString('base64'),
    ]);
  });

  it('TC-R1-12-60 (save) a save over a stored number that does not decrypt gives 500 and writes nothing', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    await w.full(k1);
    // The stored key ID is k9: no key of the ring.
    await asMigrator(w, (client) =>
      client.query(
        "update public.candidate_profile set aadhaar_key_id = 'k9' where account_id = $1::uuid",
        [a1.id],
      ),
    );
    const bodies = [
      ['personal', { version: 5, ...PERS1, fatherName: 'SUBRATA KUMAR MONDAL' }],
      ['aadhaar', { version: 5, aadhaar: null }],
    ] as const;
    for (const [section, body] of bodies) {
      await expectNoChange(w, a1.id, async () => {
        const res = await w.put(section, k1, body);
        expectError(res, 500, 'internal_error');
        expectDecryptLine(c, baseFieldNames(c), res, { accountId: a1.id, keyId: 'k9' });
        expect(
          eventsOf(c, 'profile_update_failed').filter(
            (line) => line.requestId === requestIdOf(res),
          ),
        ).toEqual([]);
      });
    }
    expect((await w.profileRow(a1.id))?.version).toBe(5);
    expect(eventsOf(c, EVENT)).toHaveLength(2);
    expect(eventsOf(c, 'profile_update_failed')).toEqual([]);
  });
});
