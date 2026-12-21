import { readFileSync } from 'node:fs';

/** The test drive `efr_test` of R1-87 (not a file of `drives/`). */
const EFR_FILE = new URL('../fixtures/efr_test/v1.json', import.meta.url);
/** The masters file of the repository. */
const MASTERS_FILE = new URL('../../../../masters/v1.json', import.meta.url);

/** The path of the fixture as the loader gets it. */
export const EFR_PATH = 'efr_test/v1.json';

/** A new copy of the fixture. `edit` changes the copy. */
export function efrConfig(
  edit?: (config: Record<string, unknown>) => void,
): Record<string, unknown> {
  const config = JSON.parse(readFileSync(EFR_FILE, 'utf8')) as Record<string, unknown>;
  edit?.(config);
  return config;
}

/** The bytes of a copy of the fixture. */
export function efrBytes(edit?: (config: Record<string, unknown>) => void): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(efrConfig(edit)));
}

/** The rules object of a fixture copy. */
export function rulesOf(config: Record<string, unknown>): Record<string, unknown> {
  return config.rules as Record<string, unknown>;
}

/** The form fields of a fixture copy. */
export function fieldsOf(config: Record<string, unknown>): Record<string, unknown>[] {
  return (rulesOf(config).form as { fields: Record<string, unknown>[] }).fields;
}

/** The first entry of `rules.profileAreas` of a fixture copy. */
export function areaOf(config: Record<string, unknown>, index = 0): Record<string, unknown> {
  return (rulesOf(config).profileAreas as Record<string, unknown>[])[index] as Record<
    string,
    unknown
  >;
}

/** Removes the rule `bengali_required` from a fixture copy. */
export function withoutRule(config: Record<string, unknown>): void {
  (rulesOf(config).eligibility as { rules: unknown[] }).rules = [];
}

/** A yes_no field of the section `personal`. */
export function yesNoField(id: string): Record<string, unknown> {
  return {
    id,
    section: 'personal',
    type: 'yes_no',
    required: false,
    label: { en: `Field ${id}`, bn: `ক্ষেত্র ${id}` },
  };
}

/** The district and subdivision codes of masters/v1.json (JSON.parse of the file; no import of @prb/profile). */
export function masterCodes(): { districts: Set<string>; subdivisions: Set<string> } {
  const masters = JSON.parse(readFileSync(MASTERS_FILE, 'utf8')) as {
    districts: { code: string }[];
    subdivisions: { code: string }[];
  };
  return {
    districts: new Set(masters.districts.map((row) => row.code)),
    subdivisions: new Set(masters.subdivisions.map((row) => row.code)),
  };
}
