// The cursor of the queue list of R1-26 (planner decision D6): version 2 binds the filter
// (status, drive, olderThanDays) and the cutoff of the first page. A cursor of another filter, a
// changed cursor and an R1-08 cursor are refused.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decodeCursor,
  encodeCursor,
  type CursorFilter,
  type CursorPosition,
} from '../src/duplicate/cursor.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

const F: CursorFilter = { status: 'open', drive: 'kpsi26', olderThanDays: 7 };
const P: CursorPosition = {
  filter: F,
  cutoffText: '2026-12-08T10:00:00.000Z',
  detectedAtText: '2026-11-15T10:00:00.001000Z',
  id: '3f1c2b9e-7d4a-4c1e-9b2f-0a1b2c3d4e5f',
};

// A cursor of the payload text with a correct check.
function made(text: string): string {
  const payload = Buffer.from(text, 'utf8').toString('base64url');
  return `${payload}.${createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16)}`;
}

describe('the cursor of the queue list (R1-26)', () => {
  it('TC-R1-26-23 (cursor) a cursor is valid only for its own filter', () => {
    const text = encodeCursor(P);
    expect(decodeCursor(text, F)).toStrictEqual(P);

    for (const other of [
      { ...F, status: 'duplicate' },
      { ...F, drive: null },
      { ...F, drive: 'wbpc26' },
      { ...F, olderThanDays: null },
      { ...F, olderThanDays: 30 },
    ] as const) {
      expect(decodeCursor(text, other), JSON.stringify(other)).toBeUndefined();
    }
    for (let index = 0; index < text.length; index += 1) {
      const current = text.charAt(index);
      const other = ALPHABET.split('').find((char) => char !== current) ?? 'A';
      const changed = `${text.slice(0, index)}${other}${text.slice(index + 1)}`;
      expect(decodeCursor(changed, F), `position ${String(index)}`).toBeUndefined();
    }
    // A cutoff with no age, an age with no cutoff, an R1-08 payload of 3 parts, a bad text.
    const noAge = { ...F, olderThanDays: null };
    expect(
      decodeCursor(
        made(`v2|open|kpsi26||2026-12-08T10:00:00.000Z|${P.detectedAtText}|${P.id}`),
        noAge,
      ),
    ).toBeUndefined();
    expect(decodeCursor(made(`v2|open|kpsi26|7||${P.detectedAtText}|${P.id}`), F)).toBeUndefined();
    expect(
      decodeCursor(made(`open|${P.detectedAtText}|${P.id}`), {
        status: 'open',
        drive: null,
        olderThanDays: null,
      }),
    ).toBeUndefined();
    expect(decodeCursor('xyz', F)).toBeUndefined();

    const plain: CursorPosition = {
      filter: { status: 'open', drive: null, olderThanDays: null },
      cutoffText: null,
      detectedAtText: P.detectedAtText,
      id: P.id,
    };
    expect(decodeCursor(encodeCursor(plain), plain.filter)).toStrictEqual(plain);

    const long: CursorPosition = {
      ...P,
      filter: { status: 'not_duplicate', drive: `d${'a'.repeat(52)}`, olderThanDays: 365 },
    };
    const longText = encodeCursor(long);
    expect(longText).toMatch(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/);
    expect(decodeCursor(longText, long.filter)).toStrictEqual(long);
  });
});
