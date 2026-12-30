import { readFileSync } from 'node:fs';
import { loadDriveConfigText } from '@prb/drives';
import type { ProfileFacts } from '@prb/eligibility';
import type { JsonObject, LoadedDrive } from './drives.js';

/** The test drive `cert_test` of R1-153 (the fixture of @prb/drives, not a file of `drives/`). */
const CERT_FILE = new URL('../../../drives/test/fixtures/cert_test/v1.json', import.meta.url);

/** The fixture `cert_test`, changed by `edit`, loaded with loadDriveConfigText. */
export function certificateDrive(edit?: (config: JsonObject) => void): LoadedDrive {
  const config = JSON.parse(readFileSync(CERT_FILE, 'utf8')) as JsonObject;
  edit?.(config);
  const result = loadDriveConfigText(JSON.stringify(config));
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return { facts: result.facts, rules: result.rules };
}

/** The profile facts of an invented candidate of West Bengal. */
export function certificateFacts(category: string): ProfileFacts {
  return {
    dateOfBirth: '2002-05-17',
    gender: 'female',
    category,
    permanentStateCode: 'IN-WB',
    permanentDistrictCode: null,
    permanentSubdivisionCode: null,
  };
}

/** The 3 details of a certificate with the issue date. */
export function detailsOf(id: string, date: string): Record<string, string> {
  return {
    [`${id}_no`]: `TEST/${id}/1`,
    [`${id}_date`]: date,
    [`${id}_authority`]: 'Test Office',
  };
}
