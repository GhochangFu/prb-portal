// R1-144: the check of guide.json, for the portal and for the script that writes it.
import { describe, expect, it } from 'vitest';
import { type Guide, isGuideDriveCode, parseGuide } from '../lib/guide-format.js';
import { guideJson } from './guide-fixtures.js';

type Loose = Record<string, unknown>;

/** The guide after a change, through the check. */
function after(change: (guide: Guide) => void): Guide | null {
  const guide = guideJson();
  change(guide);
  return parseGuide(guide);
}

const step = (guide: Guide, index = 0): Guide['steps'][number] => {
  const found = guide.steps[index];
  if (found === undefined) throw new Error('no step');
  return found;
};
const field = (guide: Guide): Guide['steps'][number]['fields'][number] => {
  const found = step(guide).fields[0];
  if (found === undefined) throw new Error('no field');
  return found;
};

describe('the check of a guide', () => {
  it('TC-R1-144-01 the test guide is correct, also with no phone pictures', () => {
    expect(parseGuide(guideJson())).toEqual(guideJson());
    const noPhone = after((guide) => {
      for (const one of guide.steps) {
        delete one.shots.phone;
        for (const item of one.fields) delete item.boxes.phone;
      }
    });
    expect(noPhone).not.toBeNull();
  });

  it.each<[string, (guide: Guide) => void]>([
    ['an unknown key', (g) => Object.assign(g, { extra: 1 })],
    ['an unknown key of a field', (g) => Object.assign(field(g), { html: '<b>' })],
    ['another format version', (g) => ((g as unknown as Loose).formatVersion = 2)],
    ['no version of the drive', (g) => (g.configVersion = 0)],
    ['a wrong date', (g) => (g.madeOn = '2024-13-01')],
    ['a wrong drive code', (g) => (g.driveCode = '../t_guide')],
    ['no step', (g) => (g.steps = [])],
    ['2 steps with 1 ID', (g) => (step(g, 1).id = step(g).id)],
    ['a step ID that is no anchor', (g) => (step(g).id = 'a b')],
    ['2 fields with 1 ID', (g) => (field(g).id = 'dob')],
    ['an empty text', (g) => (field(g).action = { en: '' })],
    ['a box right of the picture', (g) => (field(g).boxes.desktop.w = 601)],
    ['a box below the picture', (g) => (field(g).boxes.desktop.y = 341)],
    ['a box with a negative place', (g) => (field(g).boxes.desktop.x = -1)],
    [
      'a phone box out of the picture',
      (g) => (field(g).boxes.phone = { x: 0, y: 0, w: 391, h: 9 }),
    ],
    ['a phone box with no phone picture', (g) => delete step(g).shots.phone],
    ['1 file for 2 pictures', (g) => (step(g, 1).shots.desktop.file = step(g).shots.desktop.file)],
  ])('TC-R1-144-01 refused: %s', (_name, change) => {
    expect(after(change)).toBeNull();
  });

  it.each([
    '../x.webp',
    'a/b.webp',
    'a\\b.webp',
    '.webp',
    'a..webp',
    'A.webp',
    'a.svg',
    'guide.json',
    'a%2fb.webp',
    'a.webp\n',
    '',
  ])('TC-R1-144-01 the file name %j is refused', (file) => {
    expect(after((guide) => (step(guide).shots.desktop.file = file))).toBeNull();
  });

  it('TC-R1-144-01 only a drive code has a guide', () => {
    for (const code of ['t_guide', 'efr_rifleman_2027']) expect(isGuideDriveCode(code)).toBe(true);
    for (const code of ['', '..', '.', 'a/b', 'A', '1a', '__proto__', 'a\n', 'a'.repeat(54)]) {
      expect(isGuideDriveCode(code), code).toBe(false);
    }
    for (const value of [null, [], 'x', {}]) expect(parseGuide(value)).toBeNull();
  });
});
