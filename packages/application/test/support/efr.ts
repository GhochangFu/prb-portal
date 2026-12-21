import { readFileSync } from 'node:fs';
import { loadDriveConfigText } from '@prb/drives';
import type { ProfileFacts } from '@prb/eligibility';
import type { JsonObject, LoadedDrive } from './drives.js';

/** The test drive `efr_test` of R1-87 (the fixture of @prb/drives, not a file of `drives/`). */
const EFR_FILE = new URL('../../../drives/test/fixtures/efr_test/v1.json', import.meta.url);

/** The fixture `efr_test`, changed by `edit`, loaded with loadDriveConfigText. */
export function efr(edit?: (config: JsonObject) => void): LoadedDrive {
  const config = JSON.parse(readFileSync(EFR_FILE, 'utf8')) as JsonObject;
  edit?.(config);
  const result = loadDriveConfigText(JSON.stringify(config));
  if (!result.ok) {
    throw new Error(`the fixture does not load: ${JSON.stringify(result.errors)}`);
  }
  return { facts: result.facts, rules: result.rules };
}

/** The `rules` object of a fixture copy. */
export function efrRules(config: JsonObject): JsonObject {
  return config.rules as JsonObject;
}

function facts(
  permanentStateCode: string,
  permanentDistrictCode: string | null,
  permanentSubdivisionCode: string | null,
): ProfileFacts {
  return {
    dateOfBirth: '2000-06-15',
    gender: 'male',
    category: 'UR',
    permanentStateCode,
    permanentDistrictCode,
    permanentSubdivisionCode,
  };
}

/** The facts of the fixture table of the plan (a hill subdivision and a plain subdivision). */
export const P_HILL = facts('IN-WB', '8', '55');
export const P_PLAIN = facts('IN-WB', '8', '57');
/** A West Bengal profile with no district code and no subdivision code (no area value). */
export const P_NOADDR = facts('IN-WB', null, null);
