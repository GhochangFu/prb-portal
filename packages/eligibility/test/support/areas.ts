import { readFileSync } from 'node:fs';
import { loadDriveConfigText } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import type { ProfileFacts } from '../../src/mapping.js';
import type { JsonObject } from './drives.js';

/** The test drive `efr_test` of R1-87 (the fixture of @prb/drives, not a file of `drives/`). */
const EFR_FILE = new URL('../../../drives/test/fixtures/efr_test/v1.json', import.meta.url);

/** A loaded copy of the fixture `efr_test`. */
export interface EfrDrive {
  facts: DriveFacts;
  rules: RuleConfig;
}

/** A JSON copy of the fixture. `edit` changes the copy. */
export function efrJson(edit?: (config: JsonObject) => void): JsonObject {
  const config = JSON.parse(readFileSync(EFR_FILE, 'utf8')) as JsonObject;
  edit?.(config);
  return config;
}

/** The fixture `efr_test`, changed by `edit`, loaded with loadDriveConfigText. */
export function efr(edit?: (config: JsonObject) => void): EfrDrive {
  const result = loadDriveConfigText(JSON.stringify(efrJson(edit)));
  if (!result.ok) {
    throw new Error(`the fixture does not load: ${JSON.stringify(result.errors)}`);
  }
  return { facts: result.facts, rules: result.rules };
}

/** The `rules` object of a JSON copy. */
function rulesOf(config: JsonObject): JsonObject {
  return config.rules as JsonObject;
}

/** The entries of `rules.profileAreas` of a JSON copy. */
export function areasOf(config: JsonObject): JsonObject[] {
  return rulesOf(config).profileAreas as JsonObject[];
}

/** Sets the 2 lists of the first entry of `rules.profileAreas`. */
export function setArea(config: JsonObject, districts: string[], subdivisions: string[]): void {
  const [area] = areasOf(config);
  if (area === undefined) throw new Error('no area');
  area.districts = districts;
  area.subdivisions = subdivisions;
}

/** Removes the rule `bengali_required`. */
export function withoutRule(config: JsonObject): void {
  (rulesOf(config).eligibility as { rules: unknown[] }).rules = [];
}

/** Removes the key `profileAreas`. */
export function withoutAreas(config: JsonObject): void {
  delete rulesOf(config).profileAreas;
}

/** The form fields of a JSON copy. */
export function fieldsOf(config: JsonObject): JsonObject[] {
  return (rulesOf(config).form as { fields: JsonObject[] }).fields;
}

/** A yes_no field of the section `personal`. */
export function yesNoField(id: string): JsonObject {
  return {
    id,
    section: 'personal',
    type: 'yes_no',
    required: false,
    label: { en: `Field ${id}`, bn: `ক্ষেত্র ${id}` },
  };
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

/** The profile facts of the fixture table of the plan. */
export const P_HILL = facts('IN-WB', '8', '55');
export const P_KURS = facts('IN-WB', '8', '56');
export const P_KALIM = facts('IN-WB', '22', '58');
export const P_MIRIK = facts('IN-WB', '8', '68');
export const P_PLAIN = facts('IN-WB', '8', '57');
export const P_PS55 = facts('IN-WB', '1', '6');
export const P_OTHER = facts('IN-AS', null, null);
export const P_NOADDR = facts('IN-WB', null, null);
