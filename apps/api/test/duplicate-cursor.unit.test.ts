// The cursor of the queue list (R1-08, P17): <payload>.<check>. A changed cursor is refused.
import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, type CursorPosition } from '../src/duplicate/cursor.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

// R1-26: the cursor binds the filter (no drive and no age here) and the cutoff.
const P: CursorPosition = {
  filter: { status: 'open', drive: null, olderThanDays: null },
  cutoffText: null,
  detectedAtText: '2026-12-09T10:00:00.123456Z',
  id: '3f1c2b9e-7d4a-4c1e-9b2f-0a1b2c3d4e5f',
};

describe('the cursor of the queue list', () => {
  it('TC-R1-08-52 (cursor) a changed cursor is refused', () => {
    const text = encodeCursor(P);
    expect(text).toMatch(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/);
    expect(decodeCursor(text, P.filter)).toStrictEqual(P);

    for (let index = 0; index < text.length; index += 1) {
      const current = text.charAt(index);
      const other = ALPHABET.split('').find((char) => char !== current) ?? 'A';
      const changed = `${text.slice(0, index)}${other}${text.slice(index + 1)}`;
      expect(decodeCursor(changed, P.filter), `position ${String(index)}`).toBeUndefined();
    }
    expect(decodeCursor(text, { ...P.filter, status: 'duplicate' })).toBeUndefined();
    expect(decodeCursor('xyz', P.filter)).toBeUndefined();
  });
});
