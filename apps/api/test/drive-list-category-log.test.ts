// No log line of the drive list has the category of the candidate (R1-67). The 2 warning paths of
// R1-13 run in the request: 1 rule that gets the generic text (drive_rule_text_missing, made with
// the callback of the real buildDriveItem) and 1 item that fails (drive_item_failed).
import { describe, expect, it, vi } from 'vitest';
import { eventsOf, records } from './account-world.js';
import { T1, cand, list, setClock, useDriveListWorld } from './drive-list-world.js';

/** The drive whose item throws in this file. */
const BROKEN = 'wbp_si_2024';
/** The drive whose item calls onTextError 1 time. */
const NO_TEXT = 'kp_cons_2024';

vi.mock('@prb/eligibility', async (importOriginal) => {
  const original = await importOriginal<typeof import('@prb/eligibility')>();
  return {
    ...original,
    buildDriveItem: (...args: Parameters<typeof original.buildDriveItem>) => {
      if (args[0].facts.driveCode === BROKEN) throw new TypeError('item failed');
      const item = original.buildDriveItem(...args);
      if (args[0].facts.driveCode === NO_TEXT) args[3]?.('age');
      return item;
    },
  };
});

const world = useDriveListWorld();

/** The keys of a line without the keys of its event. */
function baseKeys(line: Record<string, unknown>, own: readonly string[]): string[] {
  return Object.keys(line)
    .filter((key) => !own.includes(key))
    .sort();
}

describe('the drive list logs no category (R1-67)', () => {
  it('TC-R1-67-12 (integration) no log line has the category', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const who = await cand(w, c, {
      dob: '1995-06-15',
      gender: 'male',
      category: 'OBC',
      state: 'IN-WB',
    });
    const res = await list(c, who.cookie);
    expect(res.status).toBe(200);
    const requestId = res.headers['x-request-id'];

    const missing = eventsOf(c, 'drive_rule_text_missing');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ driveCode: NO_TEXT, ruleId: 'age', requestId });
    const failed = eventsOf(c, 'drive_item_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ driveCode: BROKEN, version: 1, requestId });
    // The 2 lines have the same standard keys of the logger, and only the keys of their event.
    const missingLine = missing[0] ?? {};
    const failedLine = failed[0] ?? {};
    const standard = baseKeys(missingLine, ['event', 'driveCode', 'ruleId', 'requestId']);
    expect(standard).toEqual(expect.arrayContaining(['level', 'time', 'msg']));
    expect(
      baseKeys(failedLine, [
        'event',
        'driveCode',
        'version',
        'requestId',
        'errorName',
        'errorCode',
      ]),
    ).toStrictEqual(standard);
    expect(failedLine.errorName).toBe('TypeError');

    // Each log record of the app (all levels, all events).
    const all = records(c);
    expect(all.length).toBeGreaterThan(0);
    for (const line of all) {
      const text = JSON.stringify(line);
      for (const word of ['categoryLabel', '"category"', 'OBC', 'ওবিসি', 'General', 'সাধারণ']) {
        expect(text, `${String(line.event)} ${word}`).not.toContain(word);
      }
    }
  });
});
