import type { RuleConfig, RuleError } from '@prb/rules';
import { echo } from './errors.js';

/**
 * R1-87: the lists `rules.profileAreas` of a drive file. The profile fills each area field from the
 * permanent address. This module has no Node import and no database: the caller gives the master
 * codes.
 */

/** The district and subdivision codes of the masters. A code that is not active is in the set. */
export interface AreaCodes {
  districts: ReadonlySet<string>;
  subdivisions: ReadonlySet<string>;
}

/**
 * The form fields that have another source: the values of PROFILE_FIELDS and the keys of
 * NO_CLAIM_VALUES of @prb/eligibility (a test of that package compares them).
 */
export const AREA_RESERVED_FIELDS: readonly string[] = [
  'gender',
  'category',
  'domicile_state',
  'ews',
  'service_group',
  'nco',
  'msp',
  'departmental',
];

/** The field IDs of `rules.profileAreas`, in order. */
export function areaFieldsOf(rules: RuleConfig): string[] {
  return (rules.profileAreas ?? []).map((area) => area.field);
}

const AREA_LISTS = ['districts', 'subdivisions'] as const;

/**
 * `unknown_code` for each code of `rules.profileAreas` that is not in `codes`. The path has the
 * prefix `rules.`; params `{ value }` when the text has 64 UTF-16 units or less, else `{}`. The
 * compare is exact text: no trim, no number form, no name. Pure. Never throws.
 */
export function checkAreaCodes(rules: RuleConfig, codes: AreaCodes): RuleError[] {
  const errors: RuleError[] = [];
  (rules.profileAreas ?? []).forEach((area, index) => {
    for (const list of AREA_LISTS) {
      const known = codes[list];
      area[list].forEach((code, position) => {
        if (known.has(code)) {
          return;
        }
        const text = echo(code);
        errors.push({
          path: `rules.profileAreas[${String(index)}].${list}[${String(position)}]`,
          code: 'unknown_code',
          params: text === undefined ? {} : { value: text },
        });
      });
    }
  });
  return errors;
}
