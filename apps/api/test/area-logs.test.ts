// R1-87: no log line of the area flows has a code, a name or the area value of the candidate
// (never log a candidate value). The lines of R1-14 and R1-16 keep their keys.
import { describe, expect, it } from 'vitest';
import { records } from './account-world.js';
import {
  ADDR_HILL,
  ADDR_OTHER,
  EFR,
  areaCand,
  efrBody,
  efrDrive,
  fillEfr,
  seedAreaMasters,
} from './area-world.js';
import { list } from './drive-list-world.js';
import { T1, saveSection, setClock, submit, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

/** The keys of pino in each line; they are not checked for values. */
const LOGGER_KEYS = [
  'level',
  'time',
  'pid',
  'hostname',
  'group',
  'msg',
  'trace_id',
  'span_id',
  'trace_flags',
];

function ownKeys(line: Record<string, unknown>): string[] {
  return Object.keys(line)
    .filter((key) => !LOGGER_KEYS.includes(key))
    .sort();
}

describe('R1-87 the logs of the area flows', () => {
  it('TC-R1-87-68 no log line has a code, a name or the area value of the candidate', async () => {
    const w = world();
    setClock(w, T1);
    await seedAreaMasters(w);
    await efrDrive(w);
    const c = await w.c();
    for (const [address, bengali] of [
      [ADDR_HILL, false],
      [ADDR_OTHER, true],
    ] as const) {
      const made = await areaCand(w, c, address);
      expect((await list(c, made.cookie)).status).toBe(200);
      const { version } = await fillEfr(c, made, bengali);
      const refused = await saveSection(c, made.cookie, EFR, 'personal', version, {
        bengali,
        hill_area: false,
      });
      expect(refused.status, refused.text).toBe(422);
      const res = await submit(c, made.cookie, EFR, await efrBody(c, made.cookie, version));
      expect(res.status, res.text).toBe(200);
    }

    const lines = records(c);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const values = Object.fromEntries(
        Object.entries(line).filter(([key]) => !LOGGER_KEYS.includes(key)),
      );
      const text = JSON.stringify(values);
      const where = String(line.event);
      for (const pattern of [/"55"/, /"8"/, /"22"/, /"57"/, /\b427\b/, /"IN-AS"/, /hill_area/]) {
        expect(text, where).not.toMatch(pattern);
      }
      for (const word of ['Darjeeling', 'Sadar', 'Hill Cart Road', 'Lake View', '734101']) {
        expect(text, where).not.toContain(word);
      }
    }
    const started = lines.filter((line) => line.event === 'application_draft_started');
    expect(started).toHaveLength(2);
    for (const line of started) {
      expect(ownKeys(line)).toStrictEqual(['accountId', 'driveCode', 'event', 'requestId']);
    }
    const submitted = lines.filter((line) => line.event === 'application_submitted');
    expect(submitted).toHaveLength(2);
    for (const line of submitted) {
      expect(ownKeys(line)).toStrictEqual([
        'accountId',
        'configVersion',
        'driveCode',
        'event',
        'requestId',
      ]);
    }
  }, 300_000);
});
