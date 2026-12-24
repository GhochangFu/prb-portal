// The cursor of a list of the master data (R1-107, planner decision P10): <payload>.<check>.
import { describe, expect, it } from 'vitest';
import { cursorOf, readCursor, type MasterFilter } from '../src/master-data/cursor.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const F: MasterFilter = { q: 'a|b', parent: 'TS11', active: null };
const LIST = 'police-stations';

describe('the cursor of a list of the master data', () => {
  it('TC-R1-107-13 (cursor) a changed cursor and a cursor of another filter are refused', () => {
    const text = cursorOf(LIST, F, 'TP111');
    expect(text).toMatch(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/);
    expect(readCursor(LIST, F, text)).toBe('TP111');
    for (let index = 0; index < text.length; index += 1) {
      const current = text.charAt(index);
      const other = Array.from(ALPHABET).find((char) => char !== current) ?? 'A';
      const changed = `${text.slice(0, index)}${other}${text.slice(index + 1)}`;
      expect(readCursor(LIST, F, changed), `position ${String(index)}`).toBeUndefined();
    }
    for (const filter of [
      { ...F, q: null },
      { ...F, q: 'a' },
      { ...F, parent: null },
      { ...F, active: true },
      { ...F, active: false },
    ]) {
      expect(readCursor(LIST, filter, text)).toBeUndefined();
    }
    expect(readCursor('subdivisions', F, text)).toBeUndefined();
    expect(readCursor(LIST, F, 'xyz')).toBeUndefined();
    // The check is not a secret: a made cursor with a wrong code is refused too.
    for (const code of ['tp111', '', 'TP111|x', 'A'.repeat(17)]) {
      expect(readCursor(LIST, F, cursorOf(LIST, F, code)), code).toBeUndefined();
    }
    const states: MasterFilter = { q: null, parent: null, active: null };
    expect(readCursor('states', states, cursorOf('states', states, 'IN-WB'))).toBe('IN-WB');
    expect(readCursor('states', states, cursorOf('states', states, 'TD1'))).toBeUndefined();
  });

  it('TC-R1-107-13 (length) the longest search text gives a cursor of the accepted length', () => {
    const filter: MasterFilter = { q: '😀'.repeat(100), parent: 'A'.repeat(16), active: false };
    const text = cursorOf(LIST, filter, 'A'.repeat(16));
    expect(text).toMatch(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/);
    expect(readCursor(LIST, filter, text)).toBe('A'.repeat(16));
  });
});
