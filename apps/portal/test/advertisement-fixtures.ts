// The advertisements for the unit tests of the public advertisement page (R1-103): the D4 drives of
// the repository and the fixture efr_test, as the route GET /candidate/v1/public/advertisements
// gives them.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDriveConfigText } from '@prb/drives';
import {
  publicAdvertisementAt,
  publicAdvertisementOf,
  type AreaNames,
  type PublicAdvertisement,
  type PublicAdvertisementFacts,
  type PublicAdvertisementsResponse,
} from '@prb/eligibility';
import { D4 } from './public-drives-fixtures.js';

// A path and not a URL: jsdom has its own URL class, which node:fs does not accept.
const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..');

function advertisementOf(path: string, areaNames?: AreaNames): PublicAdvertisementFacts {
  const loaded = loadDriveConfigText(readFileSync(join(REPO, path), 'utf8'));
  if (!loaded.ok) throw new Error(`the drive does not load: ${JSON.stringify(loaded.errors)}`);
  return publicAdvertisementOf(loaded.facts, loaded.rules, null, areaNames).advertisement;
}

export function adFacts(code: string): PublicAdvertisementFacts {
  return advertisementOf(`drives/${code}/v1.json`);
}

export const D4_ADS = D4.map(adFacts);

export const EFR_AD = advertisementOf('packages/drives/test/fixtures/efr_test/v1.json', {
  districts: new Map(),
  subdivisions: new Map(
    ['55', '56', '58', '68'].map((code) => [code, { en: 'Mirik', bn: 'মিরিক' }]),
  ),
});

export const CERT_AD = advertisementOf('packages/drives/test/fixtures/cert_test/v1.json');

/** A changed copy of wbp_cons_2024. */
export function testAd(changes: Partial<PublicAdvertisementFacts>): PublicAdvertisementFacts {
  return { ...adFacts('wbp_cons_2024'), driveCode: 't_ad', ...changes };
}

export const EDIT_WINDOW = {
  opensAt: '2024-04-08T00:00:00+05:30',
  closesAt: '2024-04-14T23:59:59+05:30',
  opensAtInstant: '2024-04-07T18:30:00.000Z',
  closesAtInstant: '2024-04-14T18:29:59.000Z',
};

export function adAt(facts: PublicAdvertisementFacts, clock: string): PublicAdvertisement {
  return publicAdvertisementAt(facts, new Date(clock));
}

/** The answer of the route with the D4 drives at the clock. */
export function advertisementsAt(now: string): PublicAdvertisementsResponse {
  return { now, advertisements: D4_ADS };
}
