// The re-check of the applications of a drive for a corrigendum, through the application port
// (R1-29, design §8.4 corrigendum point 2, lead decisions L3 and L7). The functions read the port
// page by page and keep no value of an application after a page. A worker job can call them too.
import { recheckApplications } from '@prb/drives';
import type {
  DriveConfigResult,
  RecheckApplication,
  RecheckFeeChange,
  RecheckNotEligible,
} from '@prb/drives';
import type { ApplicationSource, RecheckMarker, RecheckRun } from './types.js';

/** The count of applications of 1 page of the port. */
export const RECHECK_PAGE_SIZE = 1000;

const APPLICATION_ID = /^[A-Za-z0-9-]{1,40}$/;
const STATUSES: readonly unknown[] = ['draft', 'submitted'];
const CHANNELS: readonly unknown[] = ['online', 'esahaj'];

/** The port broke its contract (a page that is too long, a bad entry or a bad order). */
export class RecheckPortInvalid extends Error {
  constructor() {
    super('recheck_port_invalid');
    this.name = 'RecheckPortInvalid';
  }
}

/** The port threw. The message holds no text of the error of the port. */
export class RecheckSourceUnavailable extends Error {
  constructor() {
    super('recheck_source_unavailable');
    this.name = 'RecheckSourceUnavailable';
  }
}

function isApplication(entry: unknown): entry is RecheckApplication {
  if (typeof entry !== 'object' || entry === null) {
    return false;
  }
  const value = entry as Record<string, unknown>;
  return (
    typeof value.applicationId === 'string' &&
    APPLICATION_ID.test(value.applicationId) &&
    STATUSES.includes(value.status) &&
    CHANNELS.includes(value.channel) &&
    typeof value.configVersion === 'number' &&
    Number.isInteger(value.configVersion) &&
    typeof value.values === 'object' &&
    value.values !== null &&
    !Array.isArray(value.values)
  );
}

/** Reads 1 page and checks it. `lastId`: the last ID of the pages before (`null`: none). */
async function readPage(
  source: ApplicationSource,
  driveCode: string,
  lastId: string | null,
): Promise<readonly RecheckApplication[]> {
  let page: unknown;
  try {
    page = await source.page(driveCode, { afterId: lastId, limit: RECHECK_PAGE_SIZE });
  } catch {
    throw new RecheckSourceUnavailable();
  }
  if (!Array.isArray(page) || page.length > RECHECK_PAGE_SIZE) {
    throw new RecheckPortInvalid();
  }
  let previous = lastId;
  for (const entry of page) {
    // The order of code units: each ID is higher than the ID before it, also across pages.
    if (!isApplication(entry) || (previous !== null && entry.applicationId <= previous)) {
      throw new RecheckPortInvalid();
    }
    previous = entry.applicationId;
  }
  return page as readonly RecheckApplication[];
}

/**
 * Reads each page of the port from the start until a page is empty, and calls `each` for each
 * page that is not empty. Gives the marker of all pages.
 */
async function eachPage(
  source: ApplicationSource,
  driveCode: string,
  each: (page: readonly RecheckApplication[]) => void,
): Promise<RecheckMarker> {
  let count = 0;
  let lastId: string | null = null;
  for (;;) {
    const page = await readPage(source, driveCode, lastId);
    const last = page.at(-1);
    if (last === undefined) {
      return { count, lastId };
    }
    each(page);
    count += page.length;
    lastId = last.applicationId;
  }
}

/**
 * recheckApplications refused the pair of configurations (another drive, a version that is not
 * newer, or a configuration that is not loaded). The message is fixed and holds no data.
 */
export class RecheckPairRefused extends Error {
  constructor() {
    super('recheck_pair_refused');
    this.name = 'RecheckPairRefused';
  }
}

/**
 * The complete re-check list of a corrigendum, from the old to the new version of 1 drive. Throws
 * RecheckPortInvalid or RecheckSourceUnavailable for a problem of the port, and RecheckPairRefused
 * when recheckApplications refuses the 2 configurations.
 */
export async function collectRecheck(
  source: ApplicationSource,
  input: { driveCode: string; oldConfig: DriveConfigResult; newConfig: DriveConfigResult },
): Promise<RecheckRun> {
  const { oldConfig, newConfig } = input;
  // The check of the pair before the first page (no page with no application calls it).
  const pair = recheckApplications(oldConfig, newConfig, []);
  if (!pair.ok || !oldConfig.ok || !newConfig.ok) {
    throw new RecheckPairRefused();
  }
  let checked = 0;
  let otherVersion = 0;
  const notEligible: RecheckNotEligible[] = [];
  const feeChanges: RecheckFeeChange[] = [];
  const marker = await eachPage(source, input.driveCode, (page) => {
    const result = recheckApplications(oldConfig, newConfig, page);
    if (!result.ok) {
      throw new RecheckPairRefused();
    }
    // The pages are in the order of the ID, so the joined lists are in that order too.
    checked += result.checked;
    otherVersion += result.otherVersion.length;
    notEligible.push(...result.notEligible);
    feeChanges.push(...result.feeChanges);
  });
  return {
    fromVersion: oldConfig.facts.version,
    toVersion: newConfig.facts.version,
    marker,
    checked,
    notEligible,
    feeChanges,
    otherVersion,
  };
}

/** The marker of the applications of a drive now: the same paging and checks, no re-check. */
export function readRecheckMarker(
  source: ApplicationSource,
  driveCode: string,
): Promise<RecheckMarker> {
  return eachPage(source, driveCode, () => undefined);
}
