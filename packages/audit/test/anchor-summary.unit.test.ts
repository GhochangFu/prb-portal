// R1-43: the daily summary object (decision D10 of the item plan): its key, its canonical bytes
// and its reader. The summary of a day holds, for each database and audit table, the point anchor
// with the highest seq of that day, and the number of anchor objects of that day.
import { describe, expect, it } from 'vitest';
import {
  AuditJobError,
  canonicalJson,
  isAnchorKey,
  isSummaryKey,
  parseLossless,
  readSummaryObject,
  summaryBytes,
  summaryKey,
  summaryPrefix,
  type SummaryPoint,
} from '../src/index.js';

const N = '0123456789abcdef'.repeat(2);
const N0 = N.slice(1); // 31 characters
const DAY = '2026-12-07';
const DRIVE_A = 'prb_drive_drive_a';
const INT8_MAX = '9223372036854775807';
const A64 = 'a'.repeat(64);
const B64 = 'b'.repeat(64);
const POINTS: SummaryPoint[] = [
  { database: DRIVE_A, table: 'audit_change', seq: BigInt(INT8_MAX), hash: A64 },
  { database: 'prb_central', table: 'audit_event', seq: 1n, hash: B64 },
];

describe('daily summary object', () => {
  it('TC-R1-43-02 the summary key and bytes, and the reader', () => {
    // (a) the key
    const key = summaryKey(DAY, N);
    expect(key).toBe(`audit-anchor-day/2026/12/07/${N}.json`);
    expect(summaryPrefix(DAY)).toBe('audit-anchor-day/2026/12/07/');
    expect(key.startsWith(summaryPrefix(DAY))).toBe(true);
    expect(() => summaryKey(DAY, N0)).toThrow(TypeError);
    expect(() => summaryKey(DAY, N.toUpperCase())).toThrow(TypeError);
    expect(() => summaryKey('2026-12-7', N)).toThrow(TypeError);
    expect(key.startsWith('audit-anchor/')).toBe(false);
    expect(key.startsWith('audit/')).toBe(false);
    expect(isAnchorKey(key)).toBe(false);
    expect(isSummaryKey(key)).toBe(true);
    expect(isSummaryKey(`audit-anchor-day/2026/12/07/${N0}.json`)).toBe(false);
    expect(isSummaryKey(`audit-anchor/2026/12/07/${N}.json`)).toBe(false);

    // (b) the bytes
    const bytes = summaryBytes(DAY, POINTS, 24);
    expect(summaryBytes(DAY, POINTS, 24).equals(bytes)).toBe(true);
    expect(summaryBytes(DAY, [...POINTS].reverse(), 24).equals(bytes)).toBe(true);
    const text = bytes.toString('utf8');
    expect(text).toBe(canonicalJson(parseLossless(text)));
    const parsed = JSON.parse(text) as { anchors: Record<string, unknown>[] };
    expect(Object.keys(parsed).sort()).toEqual(['anchors', 'day', 'objectCount']);
    expect(parsed.anchors.map((point) => point.database)).toEqual(['prb_central', DRIVE_A]);
    for (const point of parsed.anchors) {
      expect(Object.keys(point).sort()).toEqual(['database', 'hash', 'seq', 'table']);
    }
    expect(text).toMatch(new RegExp(`"seq": ?${INT8_MAX}[,}]`));
    expect(() =>
      summaryBytes(DAY, [{ database: 'Bad-Name', table: 'audit_event', seq: 1n, hash: A64 }], 1),
    ).toThrow(AuditJobError);

    // (c) the reader
    expect(readSummaryObject(key, bytes)).toEqual({
      day: DAY,
      objectCount: 24,
      anchors: [
        { database: 'prb_central', table: 'audit_event', seq: 1n, hash: B64 },
        { database: DRIVE_A, table: 'audit_change', seq: BigInt(INT8_MAX), hash: A64 },
      ],
    });

    // (d) objects that cannot be read
    const utf8 = (value: string): Uint8Array => Buffer.from(value, 'utf8');
    const swap = (from: RegExp, to: string): Uint8Array => {
      expect(text).toMatch(from);
      return utf8(text.replace(from, to));
    };
    const bad: [string, string, Uint8Array][] = [
      ['{', key, utf8('{')],
      ['not UTF-8', key, Uint8Array.from([0xff, 0xfe])],
      ['a note', key, utf8(text.replace(/^\{/, '{"note": "x", '))],
      ['other day', key, summaryBytes('2026-12-08', POINTS, 24)],
      ['count -1', key, swap(/"objectCount": ?24/, '"objectCount": -1')],
      ['count 1.5', key, swap(/"objectCount": ?24/, '"objectCount": 1.5')],
      ['count "24"', key, swap(/"objectCount": ?24/, '"objectCount": "24"')],
      ['count 0', key, swap(/"objectCount": ?24/, '"objectCount": 0')],
      ['seq 0', key, swap(/"seq": ?1([,}])/, '"seq": 0$1')],
      ['hash 63', key, utf8(text.replace(B64, B64.slice(1)))],
      ['a point note', key, swap(/"seq": ?1([,}])/, '"seq": 1, "note": "x"$1')],
      ['not a summary key', `audit-anchor/2026/12/07/${N}.json`, bytes],
      ['an array', key, utf8('[]')],
      [
        '2 points of 1 table',
        key,
        summaryBytes(
          DAY,
          [POINTS[1] as SummaryPoint, { ...(POINTS[1] as SummaryPoint), seq: 2n }],
          24,
        ),
      ],
    ];
    for (const [name, at, input] of bad) {
      let result: unknown;
      expect(() => {
        result = readSummaryObject(at, input);
      }, name).not.toThrow();
      expect(result, name).toBeNull();
    }
  });
});
