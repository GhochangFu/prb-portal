// R1-68 (Task 9 of the item plan): the cursor of the queue of the held applications of a drive:
// `<payload>.<check>` as the cursor of the duplicate queue; the payload text is
// `h1|<drive code>|<held_at text>|<hold id>`. The cursor binds the drive of the path.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodeHoldCursor, encodeHoldCursor } from '../src/hold/hold-cursor.js';

const D = 't_nofee_2024';
const P = {
  heldAtText: '2024-03-10T06:31:00.123456Z',
  id: '0b4f8a52-9d0e-4c1b-8f7e-2d3c4b5a6978',
};

function made(text: string): string {
  const payload = Buffer.from(text, 'utf8').toString('base64url');
  const check = createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16);
  return `${payload}.${check}`;
}

describe('the cursor of the hold queue', () => {
  it('TC-R1-68-52 (cursor) a cursor of another drive, a changed cursor and a broken cursor are refused', () => {
    const cursor = encodeHoldCursor({ driveCode: D, ...P });
    expect(cursor).toMatch(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/);
    expect(decodeHoldCursor(cursor, D)).toStrictEqual(P);
    // The text has no account value: only the version, the drive, the time and the hold ID.
    const payload = cursor.split('.')[0] ?? '';
    expect(Buffer.from(payload, 'base64url').toString('utf8')).toBe(
      `h1|${D}|${P.heldAtText}|${P.id}`,
    );

    // Another drive.
    expect(decodeHoldCursor(cursor, 't_mixfee_2024')).toBeUndefined();
    // A changed payload or a changed check.
    const last = cursor.at(-1) === '0' ? '1' : '0';
    expect(decodeHoldCursor(`${cursor.slice(0, -1)}${last}`, D)).toBeUndefined();
    expect(decodeHoldCursor(`A${cursor}`, D)).toBeUndefined();
    // Broken texts.
    for (const text of ['', 'abc', '.', `${payload}.`, `.${cursor.split('.')[1] ?? ''}`]) {
      expect(decodeHoldCursor(text, D), text).toBeUndefined();
    }
    // A correct check of a payload with a bad form.
    for (const text of [
      `h2|${D}|${P.heldAtText}|${P.id}`,
      `h1|${D}|${P.heldAtText}`,
      `h1|${D}|${P.heldAtText}|${P.id}|x`,
      `h1|${D}|2024-03-10T06:31:00.123Z|${P.id}`,
      `h1|${D}|2024-03-10 06:31:00.123456+00|${P.id}`,
      `h1|${D}|${P.heldAtText}|${P.id.toUpperCase()}`,
      `h1|${D}|${P.heldAtText}|1' OR '1'='1`,
      `h1|${D}|${P.heldAtText}|42`,
    ]) {
      expect(decodeHoldCursor(made(text), D), text).toBeUndefined();
    }
    // A made cursor with the right form is a position (the cursor is not a secret).
    expect(decodeHoldCursor(made(`h1|${D}|${P.heldAtText}|${P.id}`), D)).toStrictEqual(P);
  });
});
