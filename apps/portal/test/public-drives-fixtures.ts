// The answer of GET /candidate/v1/public/drives for the tests of the home page (R1-97): the 4 drives
// of the repository (D4 of the test cases) at a clock.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDriveConfig } from '@prb/drives';
import {
  publicDrivesAt,
  publicFactsOf,
  type PublicDriveFacts,
  type PublicDrivesResponse,
} from '@prb/eligibility';

// A path and not a URL: jsdom has its own URL class, which node:fs does not accept.
const DRIVES_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../drives');

export const D4 = ['kp_si_2023', 'kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'] as const;

/** 6 April 2024, 12:00 in India: only wbp_si_2024 is open. */
export const C1 = '2024-04-06T06:30:00.000Z';
/** kp_cons_2024 is closed. */
export const END = '2024-03-29T18:30:00.000Z';

/** The public facts of a drive of the repository. */
export function publicFacts(code: string): PublicDriveFacts {
  const name = `${code}/v1.json`;
  const loaded = loadDriveConfig(
    new Uint8Array(readFileSync(join(DRIVES_ROOT, name))),
    `drives/${name}`,
  );
  if (!loaded.ok) throw new Error(`the drive does not load: ${JSON.stringify(loaded.errors)}`);
  return publicFactsOf(loaded.facts, loaded.rules, null);
}

/** The answer of the route with the D4 drives at the clock. */
export function publicAnswerAt(now: string): PublicDrivesResponse {
  return { now, drives: publicDrivesAt(D4.map(publicFacts), new Date(now)) };
}
