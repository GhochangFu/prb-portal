// The saves of a profile with an unreadable stored Aadhaar number (R1-12, owner answer Q11 B): the
// removal works with no decryption, a new number replaces the unreadable number, and a save of
// another section does not touch the 2 Aadhaar columns. No request gives 500 because of the
// decryption. Each round starts from FULL(A1) and FULL(A2) with AA2, and 1 of BAD(k9), BAD(bit),
// BAD(copy) on the row of u1 (version 5). A test has 1 round: each test starts from a new world.
import { createDecipheriv } from 'node:crypto';
import { decryptAadhaar } from '@prb/profile';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1, P2, eventsOf, expectError, type ApiApp, type Row } from './account-world.js';
import { bad, type BadKind } from './profile-bad.js';
import {
  AA2,
  ADDR2,
  PERS1,
  baseFieldNames,
  expectNoChange,
  spaced,
  useProfileWorld,
  type ProfileSection,
  type ProfileWorld,
} from './profile-world.js';
import { expectNotInText } from './helpers.js';

const world = useProfileWorld();

const DECRYPT_FAILED = 'aadhaar_decrypt_failed';
const MARKER = { redacted: true, changed: true };
const MARKER_SAME = { redacted: true, changed: false };
const KINDS: readonly BadKind[] = ['k9', 'bit', 'copy'];
// The key ID of the stored number of u1 after each kind (FULL uses the active key k2).
const STORED_KEY: Record<BadKind, string> = { k9: 'k9', bit: 'k2', copy: 'k2' };

interface Round {
  c: ApiApp;
  u1: string;
  u2: string;
  k1: string;
}

// FULL(A1), FULL(A2) with AA2, then BAD(kind) on the row of u1.
async function round(w: ProfileWorld, kind: BadKind): Promise<Round> {
  const a1 = await w.seedA1();
  const a2 = await w.seedA2();
  const c = await w.c();
  const k1 = await w.login(c, '9876500001', P1);
  const k2 = await w.login(c, '9876500002', P2);
  await w.full(k1);
  await w.full(k2, AA2);
  await bad(w, kind, a1.id, kind === 'copy' ? a2.id : undefined);
  expect((await w.profileRow(a1.id))?.version).toBe(5);
  return { c, u1: a1.id, u2: a2.id, k1 };
}

function requestIdOf(res: request.Response): string {
  return res.headers['x-request-id'] as string;
}

function versionOf(res: request.Response): number {
  return (res.body as { version: number }).version;
}

function aadhaarOf(res: request.Response): unknown {
  return (res.body as { aadhaar: unknown }).aadhaar;
}

// The log lines of the event for the request.
function linesOf(c: ApiApp, event: string, res: request.Response): Record<string, unknown>[] {
  return eventsOf(c, event).filter((line) => line.requestId === requestIdOf(res));
}

// The request wrote exactly 1 line aadhaar_decrypt_failed, with the keys of TC-R1-12-60 only:
// the base fields of the logger, event, accountId, keyId and requestId.
function expectDecryptLine(
  c: ApiApp,
  res: request.Response,
  expected: { accountId: string; keyId: string },
): void {
  const lines = linesOf(c, DECRYPT_FAILED, res);
  expect(lines).toHaveLength(1);
  const line = lines[0] ?? {};
  expect(Object.keys(line).sort()).toStrictEqual(
    [...new Set([...baseFieldNames(c), 'event', 'accountId', 'keyId', 'requestId'])].sort(),
  );
  expect(line).toMatchObject({ event: DECRYPT_FAILED, ...expected, requestId: requestIdOf(res) });
}

// The request wrote no line profile_update_failed, and its answer is not 500.
function expectNoFailure(c: ApiApp, res: request.Response): void {
  expect(res.status).not.toBe(500);
  expect(linesOf(c, 'profile_update_failed', res)).toEqual([]);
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

// The audit rows of the request: the audit_event rows and the audit_change rows.
async function auditOf(
  w: ProfileWorld,
  res: request.Response,
): Promise<{ events: Row[]; changes: Row[] }> {
  const id = requestIdOf(res);
  const events = (await w.auditEvents()).filter((row) => row.request_id === id);
  const changes = (await w.auditChanges('candidate_profile')).filter(
    (row) => row.request_id === id,
  );
  return { events, changes };
}

function remove(w: ProfileWorld, r: Round, version: number): Promise<request.Response> {
  return w.put('aadhaar', r.k1, { version, aadhaar: null });
}

function replace(
  w: ProfileWorld,
  r: Round,
  version: number,
  aadhaar: string,
): Promise<request.Response> {
  return w.put('aadhaar', r.k1, { version, aadhaar });
}

describe('the saves with an unreadable Aadhaar number', () => {
  for (const kind of KINDS) {
    it(`TC-R1-12-77 the removal works with no decryption (${kind})`, async () => {
      const w = world();
      const r = await round(w, kind);
      const u2Before = JSON.stringify(await w.profileRow(r.u2));

      // (a)
      const a = await remove(w, r, 5);
      expect(a.status).toBe(200);
      expect(versionOf(a)).toBe(6);
      expect(aadhaarOf(a)).toBeNull();
      expect(await storedOf(w, r.u1)).toStrictEqual({ bytes: null, keyId: null });
      const { events, changes } = await auditOf(w, a);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ action: 'profile.aadhaar_remove' });
      expect(events[0]?.old_value).toStrictEqual({ aadhaar: MARKER });
      expect(events[0]?.new_value).toStrictEqual({ aadhaar: null });
      expect(changes).toHaveLength(1);
      expect((changes[0]?.old_row as Row).aadhaar_ciphertext).toStrictEqual(MARKER);
      expect((changes[0]?.new_row as Row).aadhaar_ciphertext).toBeNull();
      expect(linesOf(r.c, 'profile_updated', a)).toMatchObject([
        { section: 'aadhaar', result: 'changed' },
      ]);
      expect(linesOf(r.c, DECRYPT_FAILED, a)).toEqual([]);
      expectNoFailure(r.c, a);

      // (b) The same request with version 6.
      await expectNoChange(w, r.u1, async () => {
        const b = await remove(w, r, 6);
        expect(b.status).toBe(200);
        expect(versionOf(b)).toBe(6);
        expect(linesOf(r.c, 'profile_updated', b)).toMatchObject([
          { section: 'aadhaar', result: 'unchanged' },
        ]);
        expect(linesOf(r.c, DECRYPT_FAILED, b)).toEqual([]);
        expectNoFailure(r.c, b);
      });

      expect(JSON.stringify(await w.profileRow(r.u2))).toBe(u2Before);
    });
  }

  it('TC-R1-12-77 (c) an old version gives 409 with no decryption (bit)', async () => {
    const w = world();
    const r = await round(w, 'bit');
    const u2Before = JSON.stringify(await w.profileRow(r.u2));
    await expectNoChange(w, r.u1, async () => {
      const res = await remove(w, r, 4);
      expectError(res, 409, 'profile_changed');
      expect(linesOf(r.c, DECRYPT_FAILED, res)).toEqual([]);
      expectNoFailure(r.c, res);
    });
    expect(JSON.stringify(await w.profileRow(r.u2))).toBe(u2Before);
  });

  for (const kind of KINDS) {
    it(`TC-R1-12-78 a new number replaces an unreadable number (${kind})`, async () => {
      const w = world();
      const r = await round(w, kind);
      const u2Before = JSON.stringify(await w.profileRow(r.u2));
      const old = await storedOf(w, r.u1);

      // (a)
      const a = await replace(w, r, 5, '4567 8901 2341');
      expect(a.status).toBe(200);
      expect(versionOf(a)).toBe(6);
      expect(aadhaarOf(a)).toStrictEqual({ last4: '2341' });
      const { bytes, keyId } = await storedOf(w, r.u1);
      if (bytes === null) throw new Error('no stored number');
      expect(keyId).toBe('k2');
      expect(bytes).toHaveLength(40);
      expect(bytes.equals(old.bytes ?? Buffer.alloc(0))).toBe(false);
      // The test decrypts with node:crypto: IV 12 bytes, ciphertext 12 bytes, tag 16 bytes.
      const decipher = createDecipheriv('aes-256-gcm', keyOf(w, 'k2'), bytes.subarray(0, 12), {
        authTagLength: 16,
      });
      decipher.setAAD(Buffer.from(`aadhaar:v1:${r.u1}:k2`, 'utf8'));
      decipher.setAuthTag(bytes.subarray(24));
      const plain = Buffer.concat([decipher.update(bytes.subarray(12, 24)), decipher.final()]);
      expect(plain.toString('utf8')).toBe('456789012341');
      const { events } = await auditOf(w, a);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ action: 'profile.aadhaar_set' });
      expect(events[0]?.old_value).toStrictEqual({ aadhaar: MARKER });
      expect(events[0]?.new_value).toStrictEqual({ aadhaar: MARKER });
      expectDecryptLine(r.c, a, { accountId: r.u1, keyId: STORED_KEY[kind] });
      expect(linesOf(r.c, 'profile_updated', a)).toMatchObject([{ result: 'changed' }]);
      expectNoFailure(r.c, a);

      // (b) The same request again with version 5: the stored number is the same.
      const answers = [a];
      await expectNoChange(w, r.u1, async () => {
        const b = await replace(w, r, 5, '4567 8901 2341');
        answers.push(b);
        expect(b.status).toBe(200);
        expect(versionOf(b)).toBe(6);
        expect(linesOf(r.c, DECRYPT_FAILED, b)).toEqual([]);
        expectNoFailure(r.c, b);
      });

      if (kind === 'copy') {
        // No answer of A1 (the retry too) gives the digits of the copied number of u2.
        expect(answers).toHaveLength(2);
        for (const res of answers) {
          for (const digits of [AA2, spaced(AA2), '1012']) {
            expectNotInText(res.text, digits);
          }
        }
        const u2 = await storedOf(w, r.u2);
        if (u2.bytes === null || u2.keyId === null) throw new Error('no stored number of u2');
        expect(decryptAadhaar(w.ring(), r.u2, { keyId: u2.keyId, bytes: u2.bytes })).toBe(AA2);
      }
      expect(JSON.stringify(await w.profileRow(r.u2))).toBe(u2Before);
    });
  }

  it('TC-R1-12-78 (c) the old number again after a changed bit (bit)', async () => {
    const w = world();
    const r = await round(w, 'bit');
    const old = await storedOf(w, r.u1);
    const res = await replace(w, r, 5, '2341 2341 2346');
    expect(res.status).toBe(200);
    expect(versionOf(res)).toBe(6);
    expect(aadhaarOf(res)).toStrictEqual({ last4: '2346' });
    const stored = await storedOf(w, r.u1);
    expect(stored.keyId).toBe('k2');
    expect(stored.bytes?.equals(old.bytes ?? Buffer.alloc(0))).toBe(false);
    expectNoFailure(r.c, res);
  });

  it('TC-R1-12-78 (d) an old version gives 409 (k9)', async () => {
    const w = world();
    const r = await round(w, 'k9');
    await expectNoChange(w, r.u1, async () => {
      const res = await replace(w, r, 4, '4567 8901 2341');
      expectError(res, 409, 'profile_changed');
      expectNoFailure(r.c, res);
    });
  });

  describe('TC-R1-12-79 a save of another section does not touch the Aadhaar columns', () => {
    // The checks of 1 request: 200, the version, the flag, exactly 1 line aadhaar_decrypt_failed
    // with the exact keys, no failure.
    function expectSaved(r: Round, res: request.Response, version: number, keyId: string): void {
      expect(res.status).toBe(200);
      expect(versionOf(res)).toBe(version);
      expect(aadhaarOf(res)).toStrictEqual({ unreadable: true });
      expectDecryptLine(r.c, res, { accountId: r.u1, keyId });
      expectNoFailure(r.c, res);
    }

    // The 2 Aadhaar columns are the same as X0; the audit rows of the request have the marker
    // with changed false and the same key ID; no audit value has the key aadhaar.
    async function expectUntouched(
      w: ProfileWorld,
      r: Round,
      res: request.Response,
      x0: { bytes: Buffer | null; keyId: string | null },
    ): Promise<void> {
      expect(await storedOf(w, r.u1)).toStrictEqual(x0);
      const { events, changes } = await auditOf(w, res);
      expect(events).toHaveLength(1);
      expect(changes).toHaveLength(1);
      const change = changes[0] ?? {};
      const oldRow = change.old_row as Row;
      const newRow = change.new_row as Row;
      expect(oldRow.aadhaar_ciphertext).toStrictEqual(MARKER_SAME);
      expect(newRow.aadhaar_ciphertext).toStrictEqual(MARKER_SAME);
      expect(oldRow.aadhaar_key_id).toBe(x0.keyId);
      expect(newRow.aadhaar_key_id).toBe(x0.keyId);
      for (const value of [events[0]?.old_value, events[0]?.new_value]) {
        expect(Object.keys(value as object)).not.toContain('aadhaar');
      }
    }

    const PERSONAL = { ...PERS1, fatherName: 'SUBRATA KUMAR MONDAL' };

    it('(a) to (e) with BAD(bit)', async () => {
      const w = world();
      const r = await round(w, 'bit');
      const x0 = await storedOf(w, r.u1);
      expect(x0.keyId).toBe('k2');
      const steps: [ProfileSection, Record<string, unknown>, (res: request.Response) => void][] = [
        [
          'personal',
          PERSONAL,
          (res) => {
            expect((res.body as { personal: Row }).personal).toMatchObject(PERSONAL);
          },
        ],
        [
          'address',
          {
            permanent: ADDR2,
            confirmPermanentStateCode: ADDR2.stateCode,
            communicationSameAsPermanent: true,
            communication: null,
          },
          (res) => {
            // The codes and the texts of ADDR2; the master rows give the codes.
            expect((res.body as { address: unknown }).address).toMatchObject({
              permanent: {
                state: { code: ADDR2.stateCode },
                line: ADDR2.line,
                district: { code: 'TD2' },
                districtName: null,
                policeStation: { code: 'TP211' },
                policeStationName: null,
                postOffice: ADDR2.postOffice,
                pinCode: ADDR2.pinCode,
                railwayStation: ADDR2.railwayStation,
              },
              communicationSameAsPermanent: true,
              communication: null,
            });
          },
        ],
        [
          'education',
          { items: [] },
          (res) => {
            expect((res.body as { education: unknown }).education).toStrictEqual([]);
          },
        ],
        [
          'languages',
          { items: [{ language: 'bengali', ability: 'read_write_speak' }] },
          (res) => {
            expect((res.body as { languages: unknown }).languages).toStrictEqual([
              { language: 'bengali', ability: 'read_write_speak' },
            ]);
          },
        ],
      ];
      // (a) to (d)
      for (const [index, [section, body, check]] of steps.entries()) {
        const res = await w.put(section, r.k1, { version: 5 + index, ...body });
        expectSaved(r, res, 6 + index, 'k2');
        check(res);
        await expectUntouched(w, r, res, x0);
      }
      // (e) The request of (a) again with version 5: the same values, no write.
      await expectNoChange(w, r.u1, async () => {
        const res = await w.put('personal', r.k1, { version: 5, ...PERSONAL });
        expectSaved(r, res, 9, 'k2');
      });
      expect(await storedOf(w, r.u1)).toStrictEqual(x0);
    });

    it('(f) with BAD(k9)', async () => {
      const w = world();
      const r = await round(w, 'k9');
      const x0 = await storedOf(w, r.u1);
      expect(x0.keyId).toBe('k9');
      const res = await w.put('personal', r.k1, { version: 5, ...PERSONAL });
      expectSaved(r, res, 6, 'k9');
      expect((res.body as { personal: Row }).personal).toMatchObject(PERSONAL);
      await expectUntouched(w, r, res, x0);
    });
  });
});
