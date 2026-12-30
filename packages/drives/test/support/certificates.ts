import { readFileSync } from 'node:fs';
import type { RuleConfig } from '@prb/rules';
import { loadDriveConfig } from '../../src/index.js';
import type { DriveFacts } from '../../src/index.js';

/** The test drive `cert_test` of R1-153 (not a file of `drives/`): the certificates with details. */
const CERT_FILE = new URL('../fixtures/cert_test/v1.json', import.meta.url);

export type JsonMap = Record<string, unknown>;

/** The bytes of a copy of the fixture. `edit` changes the copy. */
export function certBytes(edit?: (config: JsonMap) => void): Uint8Array {
  const config = JSON.parse(readFileSync(CERT_FILE, 'utf8')) as JsonMap;
  edit?.(config);
  return new TextEncoder().encode(JSON.stringify(config));
}

/** The loaded fixture. Throws the errors of the loader. */
export function certDrive(edit?: (config: JsonMap) => void): {
  facts: DriveFacts;
  rules: RuleConfig;
} {
  const result = loadDriveConfig(certBytes(edit), 'cert_test/v1.json');
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return { facts: result.facts, rules: result.rules };
}

/** The values of an invented candidate of the category; the details are not given. */
export function certValues(
  category: 'G' | 'O' | 'C' | 'T' | 'EWS',
  details: JsonMap = {},
): JsonMap {
  return {
    birth_date: '2002-05-17',
    gender: 'F',
    category: category === 'EWS' ? 'G' : category,
    domicile_state: '36',
    ews: category === 'EWS',
    driving_licence: false,
    ...details,
  };
}

/** The 3 details of a certificate with the issue date. */
export function detailsOf(id: string, date: string): JsonMap {
  return {
    [`${id}_no`]: `TEST/${id}/1`,
    [`${id}_date`]: date,
    [`${id}_authority`]: 'Test Office',
  };
}
