import { readdirSync, readFileSync } from 'node:fs';
import { loadDriveConfig } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { driveValuesOf } from '../src/mapping.js';
import type { ProfileFacts } from '../src/mapping.js';
import { precheckDrive } from '../src/precheck.js';
import { P_HILL, P_OTHER, P_PLAIN } from './support/areas.js';

const DRIVES_ROOT = new URL('../../../drives/', import.meta.url);

/** Each file `drives/<code>/v<n>.json` of the repository. */
const FILES = readdirSync(DRIVES_ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) =>
    readdirSync(new URL(`${entry.name}/`, DRIVES_ROOT))
      .filter((name) => /^v[0-9]+\.json$/.test(name))
      .map((name) => `${entry.name}/${name}`),
  )
  .sort();

function withoutCodes(profile: ProfileFacts): ProfileFacts {
  return { ...profile, permanentDistrictCode: null, permanentSubdivisionCode: null };
}

describe('TC-R1-87-44 the existing drives give the same results', () => {
  it('TC-R1-87-44 the repository has drive files', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(7);
  });

  describe.each(FILES)('%s', (file) => {
    const bytes = new Uint8Array(readFileSync(new URL(file, DRIVES_ROOT)));
    const result = loadDriveConfig(bytes, file);
    if (!result.ok) throw new Error(`${file} does not load`);
    const { rules } = result;

    it.each([
      ['P_HILL', P_HILL],
      ['P_PLAIN', P_PLAIN],
      ['P_OTHER', P_OTHER],
    ])('TC-R1-87-44 %s gives the results of the 4 facts', (_name, profile) => {
      expect(rules.profileAreas).toBeUndefined();
      const sets = driveValuesOf(profile, rules);
      expect(sets).toStrictEqual(driveValuesOf(withoutCodes(profile), rules));
      for (const set of sets) {
        expect(Object.hasOwn(set, 'hill_area')).toBe(false);
      }
      expect(precheckDrive(rules, profile)).toStrictEqual(
        precheckDrive(rules, withoutCodes(profile)),
      );
    });
  });
});
