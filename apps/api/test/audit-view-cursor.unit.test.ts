// R1-28 (planner decision D5): the cursor of the audit list: <payload>.<check>, the payload holds
// the recorded_at text, the id and the digest of the filter.
import { describe, expect, it } from 'vitest';
import { encodeCursor } from '../src/duplicate/cursor.js';
import { decodeAuditCursor, encodeAuditCursor, filterDigest } from '../src/audit-view/cursor.js';
import type { AuditViewFilter } from '../src/audit-view/filter.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

const F: AuditViewFilter = {
  source: 'event',
  db: 'central',
  from: new Date('2026-12-08T06:00:00.000Z'),
  to: new Date('2026-12-08T10:00:00.000Z'),
  actorId: null,
  actorRole: null,
  action: null,
  objectType: null,
  objectId: null,
  tableName: null,
  operation: null,
  rowId: null,
};
const P = { recordedAt: '2026-12-08T08:00:00.000000Z', id: '102' };

describe('the cursor of the audit list', () => {
  it('R1-28 support: a cursor goes there and back', () => {
    const digest = filterDigest(F);
    expect(digest).toMatch(/^[0-9a-f]{16}$/);
    const cursor = encodeAuditCursor(P, digest);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/);
    expect(decodeAuditCursor(cursor, digest)).toStrictEqual(P);
    const big = { recordedAt: '2026-12-08T08:00:00.123456Z', id: '9223372036854775807' };
    expect(decodeAuditCursor(encodeAuditCursor(big, digest), digest)).toStrictEqual(big);
    // The digest depends on each filter value, not on the cursor.
    expect(filterDigest({ ...F })).toBe(digest);
    expect(filterDigest({ ...F, db: 'kpsi26' })).not.toBe(digest);
    expect(filterDigest({ ...F, actorRole: 'prb_admin' })).not.toBe(digest);
    expect(filterDigest({ ...F, from: new Date('2026-12-08T06:00:00.001Z') })).not.toBe(digest);
    expect(filterDigest({ ...F, source: 'change' })).not.toBe(digest);
  });

  it('R1-28 support: a changed payload, a changed check, another digest, a cursor of R1-08 and a text of 401 characters give null', () => {
    const digest = filterDigest(F);
    const cursor = encodeAuditCursor(P, digest);
    for (let index = 0; index < cursor.length; index += 1) {
      const current = cursor.charAt(index);
      if (current === '.') continue;
      // In the check, another hex digit; in the payload, another base64url character.
      const choices = index > cursor.indexOf('.') ? '0123456789abcdef' : ALPHABET;
      const other = choices.split('').find((char) => char !== current) ?? 'A';
      const changed = `${cursor.slice(0, index)}${other}${cursor.slice(index + 1)}`;
      expect(decodeAuditCursor(changed, digest), `position ${String(index)}`).toBeNull();
    }
    expect(decodeAuditCursor('abc.0123456789abcdef', digest)).toBeNull();
    expect(decodeAuditCursor(cursor, filterDigest({ ...F, db: 'kpsi26' }))).toBeNull();
    const queue = encodeCursor({
      filter: { status: 'open', drive: null, olderThanDays: null },
      cutoffText: null,
      detectedAtText: '2026-12-09T10:00:00.123456Z',
      id: '3f1c2b9e-7d4a-4c1e-9b2f-0a1b2c3d4e5f',
    });
    expect(decodeAuditCursor(queue, digest)).toBeNull();
    expect(decodeAuditCursor(`${'A'.repeat(401)}.0123456789abcdef`, digest)).toBeNull();
    expect(decodeAuditCursor('', digest)).toBeNull();
    // A payload with a bad time or a bad id, with a correct check.
    for (const bad of [
      { recordedAt: '2026-12-08T08:00:00.000Z', id: '102' },
      { recordedAt: '2026-12-08T08:00:00.000000Z', id: '0102' },
      { recordedAt: '2026-12-08T08:00:00.000000Z', id: '9223372036854775808' },
      { recordedAt: '2026-12-08T08:00:00.000000Z', id: '0' },
    ]) {
      expect(
        decodeAuditCursor(encodeAuditCursor(bad, digest), digest),
        JSON.stringify(bad),
      ).toBeNull();
    }
  });
});
