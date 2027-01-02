// The world of the certificate details (R1-153 part 1): the test drive cert_test of @prb/drives,
// moved from 2026/2027 to the window of 2024 of the other tests. The renewed OBC certificate is
// necessary for an original before 2024-01-01, and an EWS certificate is good from 2024-02-01.
import { readFileSync } from 'node:fs';
import { F1, J } from '@prb/files/test-support';
import { expect } from 'vitest';
import type { ApiApp } from './account-world.js';
import { testDrive } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import { SIGNATURE, cand, fillDraft, type Cand } from './submit-world.js';
import type { CandValues } from './draft-world.js';

export const CERT = 't_cert_2024';
/** A document of 120 KiB (the drive file accepts 100 to 500 KB). */
export const DOCUMENT = J(600, 400, 122_880);

const FIXTURE = new URL(
  '../../../packages/drives/test/fixtures/cert_test/v1.json',
  import.meta.url,
);

const DATES: readonly (readonly [string, string])[] = [
  ['2026-12-01T00:00:00+05:30', '2024-03-07T00:00:01+05:30'],
  ['2027-01-31T23:59:59+05:30', '2024-04-05T23:59:59+05:30'],
  ['2027-02-05T00:00:00+05:30', '2024-04-08T00:00:00+05:30'],
  ['2027-02-10T23:59:59+05:30', '2024-04-14T23:59:59+05:30'],
  ['2027-01-01', '2024-01-01'],
  ['2026-01-01', '2024-01-01'],
  ['2026-04-01', '2024-02-01'],
];

type JsonObject = Record<string, unknown>;

/** The drive t_cert_2024, or the same drive with another code (version 1, published). */
export function certDrive(
  w: ProfileWorld,
  code: string = CERT,
  edit?: (config: JsonObject) => void,
): Promise<void> {
  return testDrive(w, code, (config) => {
    const text = DATES.reduce(
      (all, [from, to]) => all.replaceAll(from, to),
      readFileSync(FIXTURE, 'utf8'),
    );
    const fixture = JSON.parse(text) as JsonObject;
    const { driveCode, version } = config;
    for (const key of Object.keys(config)) Reflect.deleteProperty(config, key);
    for (const [key, value] of Object.entries({ ...fixture, driveCode, version })) {
      Reflect.set(config, key, value);
    }
    (config.rules as JsonObject).version = `${code}.v${String(version)}`;
    edit?.(config);
  });
}

/** The 3 details of a certificate with the issue date. */
export function detailsOf(id: string, date: string): Record<string, string> {
  return {
    [`${id}_no`]: `TESTNO/${id}/77`,
    [`${id}_date`]: date,
    [`${id}_authority`]: `Test Office ${id}`,
  };
}

/** A draft of a new account with the details and the files of the documents. */
export async function certDraft(
  w: ProfileWorld,
  c: ApiApp,
  values: CandValues,
  details: JsonObject | null,
  documents: readonly string[],
  // R1-172: another drive, and an account that exists.
  options: { code?: string; made?: Cand } = {},
): Promise<Cand & { version: number }> {
  const made = options.made ?? (await cand(w, c, values));
  const filled = await fillDraft(
    c,
    made,
    options.code ?? CERT,
    [
      ['personal', { driving_licence: false }],
      ...(details === null ? [] : [['certificates', details] as [string, JsonObject]]),
    ],
    [
      ['photo', F1],
      ['signature', SIGNATURE],
      ...documents.map((id) => [`document.${id}`, DOCUMENT] as const),
    ],
  );
  expect(filled.version).toBeGreaterThan(1);
  return filled;
}
