// R1-41: the key, the bytes, the retain-until time and the reader of an anchor object (design
// 14.4, hourly anchor). 1 object for each run (decision D1 of the item plan).
import { describe, expect, it } from 'vitest';
import {
  AuditJobError,
  MAX_ANCHOR_BYTES,
  anchorBytes,
  anchorKey,
  anchorRetainUntil,
  canonicalJson,
  isAnchorKey,
  istDay,
  parseLossless,
  readAnchorObject,
  retainUntil,
  type AuditAnchor,
} from '../src/index.js';

const NONCE = 'ab'.repeat(16);
const A64 = 'a'.repeat(64);
const AT = new Date('2026-12-07T04:35:00.000Z');
const DRIVE_A = 'prb_drive_drive_a';

describe('anchor object', () => {
  it('TC-R1-41-04 the bytes of an anchor keep each digit of the seq, and the reader gives it back', () => {
    for (const text of ['1', '9007199254740993', '9223372036854775807']) {
      const anchors: AuditAnchor[] = [
        { database: DRIVE_A, table: 'audit_change', seq: BigInt(text), hash: A64 },
      ];
      const bytes = anchorBytes(AT, anchors);
      const body = bytes.toString('utf8');
      expect(body).toMatch(new RegExp('"seq": ?' + text + '[,}]'));
      if (text === '9007199254740993') expect(body).not.toContain('9007199254740992');
      expect(readAnchorObject(bytes)).toEqual([
        { database: DRIVE_A, table: 'audit_change', kind: 'point', seq: BigInt(text), hash: A64 },
      ]);
      expect(anchorBytes(AT, anchors).equals(anchorBytes(AT, anchors))).toBe(true);
      expect(body).toBe(canonicalJson(parseLossless(body)));

      const parsed = JSON.parse(body) as { anchoredAt: unknown; anchors: object[] };
      expect(Object.keys(parsed).sort()).toEqual(['anchoredAt', 'anchors']);
      expect(parsed.anchoredAt).toBe('2026-12-07T04:35:00.000Z');
      for (const anchor of parsed.anchors) {
        expect(Object.keys(anchor).sort()).toEqual(['database', 'hash', 'seq', 'table']);
      }
    }

    const empty = anchorBytes(AT, [
      { database: DRIVE_A, table: 'audit_change', seq: null, hash: null },
    ]);
    expect(readAnchorObject(empty)).toEqual([
      { database: DRIVE_A, table: 'audit_change', kind: 'empty' },
    ]);
  });

  it('TC-R1-41-05 the key names the IST day and hour of the clock', () => {
    const cases: [string, string][] = [
      ['2026-12-07T10:05:00+05:30', `audit-anchor/2026/12/07/10/0500000-${NONCE}.json`],
      ['2026-12-07T10:59:59.999+05:30', `audit-anchor/2026/12/07/10/5959999-${NONCE}.json`],
      ['2026-12-07T11:00:00.000+05:30', `audit-anchor/2026/12/07/11/0000000-${NONCE}.json`],
      ['2026-12-07T23:59:59.999+05:30', `audit-anchor/2026/12/07/23/5959999-${NONCE}.json`],
      ['2026-12-08T00:00:00.000+05:30', `audit-anchor/2026/12/08/00/0000000-${NONCE}.json`],
      ['2026-12-07T18:29:59.999Z', `audit-anchor/2026/12/07/23/5959999-${NONCE}.json`],
    ];
    for (const [clock, expected] of cases) {
      const key = anchorKey(new Date(clock), NONCE);
      expect(key, clock).toBe(expected);
      expect(key.startsWith('audit-anchor/')).toBe(true);
      expect(key.startsWith('audit/')).toBe(false);
      expect(isAnchorKey(key)).toBe(true);
    }
    for (const nonce of [
      'x',
      NONCE.toUpperCase(),
      NONCE.slice(1),
      `${NONCE}a`,
      'g'.repeat(32),
      '',
    ]) {
      expect(() => anchorKey(new Date(), nonce), nonce).toThrow(TypeError);
    }
    for (const bad of [
      `audit-anchor/2026/12/07/1x/0500000-${NONCE}.json`,
      `audit-anchor/2026/12/07/12/0500000-${NONCE}.json.bak`,
      'audit-anchor/2026/12/07/12.json',
      `audit-anchor/2026/13/07/12/0500000-${NONCE}.json`,
      `audit-anchor/2026/12/07/24/0500000-${NONCE}.json`,
      `audit/2026/12/07/12/0500000-${NONCE}.json`,
    ]) {
      expect(isAnchorKey(bad), bad).toBe(false);
    }
  });

  it('TC-R1-41-06 the retain-until time is the end of the IST day of the run plus the retention days', () => {
    const cases: [string, number, string][] = [
      ['2026-12-07T10:05:00+05:30', 1, '2026-12-08T18:30:00.000Z'],
      ['2026-12-07T10:05:00+05:30', 3650, '2036-12-04T18:30:00.000Z'],
      ['2026-12-07T10:05:00+05:30', 36500, '2126-11-13T18:30:00.000Z'],
      ['2026-12-07T23:59:59.999+05:30', 3650, '2036-12-04T18:30:00.000Z'],
      ['2026-12-08T00:00:00+05:30', 3650, '2036-12-05T18:30:00.000Z'],
    ];
    for (const [clock, days, expected] of cases) {
      const at = new Date(clock);
      expect(anchorRetainUntil(at, days).toISOString(), `${clock} ${String(days)}`).toBe(expected);
      expect(anchorRetainUntil(at, days)).toEqual(retainUntil(istDay(at), days));
    }
  });

  it('TC-R1-41-32 (writer) anchorBytes refuses a body over MAX_ANCHOR_BYTES', () => {
    expect(MAX_ANCHOR_BYTES).toBe(1_048_576);
    const many = (n: number): AuditAnchor[] =>
      Array.from({ length: n }, (_, i) => ({
        database: `prb_drive_d${String(i)}`,
        table: 'audit_event' as const,
        seq: BigInt(i + 1),
        hash: A64,
      }));
    let error: unknown;
    try {
      anchorBytes(AT, many(8000));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(AuditJobError);
    expect(error).toMatchObject({ code: 'anchor_too_large' });

    const bytes = anchorBytes(AT, many(100));
    expect(bytes.length).toBeLessThanOrEqual(MAX_ANCHOR_BYTES);
  });

  it('TC-R1-41-56 anchorBytes refuses a database name that the reader refuses', () => {
    const one = (database: string): AuditAnchor[] => [
      { database, table: 'audit_event', seq: 1n, hash: A64 },
    ];
    for (const database of ['prb-central', 'PRB_central', '', 'a'.repeat(64)]) {
      let error: unknown;
      try {
        anchorBytes(AT, one(database));
      } catch (e) {
        error = e;
      }
      expect(error, database).toBeInstanceOf(AuditJobError);
      expect(error, database).toMatchObject({ code: 'anchor_database_invalid' });
    }
    for (const database of ['prb_central', 'prb_drive_a']) {
      expect(readAnchorObject(anchorBytes(AT, one(database)))).toEqual([
        { database, table: 'audit_event', kind: 'point', seq: 1n, hash: A64 },
      ]);
    }
  });
});
