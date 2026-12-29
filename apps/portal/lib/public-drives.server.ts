// The public drives and the notices of the home page (R1-97 D-7), and 1 advertisement for its page
// (R1-103). The portal keeps the last good answer of each of the 2 public routes in the memory of the
// process: it has only public facts, and no value of a visitor goes into the request or into the copy.
// The state of each drive and the notices are made again for each page from the time of the answer and
// the time since then, so a copy never says "open" for a closed drive. The clock of the portal server
// is not used.
import 'server-only';
import {
  noticesOf,
  publicAdvertisementAt,
  publicDrivesAt,
  type PublicAdvertisement,
  type PublicDrive,
  type PublicNotice,
} from '@prb/eligibility';
import { cache } from 'react';
import { fetchPublicAdvertisements, fetchPublicDrives } from './candidate-api.server';
import { logFailure } from './failure-log.server';
import { publicDrivesCopySeconds } from './portal-env';

export type PublicDrivesView =
  | { status: 'ok'; nowMs: number; drives: PublicDrive[]; notices: PublicNotice[] }
  | { status: 'unavailable' };

/** `unavailable`: there is no answer, so the page cannot say that the advertisement does not exist. */
export type AdvertisementView =
  | { status: 'ok'; nowMs: number; advertisement: PublicAdvertisement }
  | { status: 'not_found' }
  | { status: 'unavailable' };

/** The published advertisements, also the closed ones (R1-132). */
export type AdvertisementsView =
  { status: 'ok'; advertisements: PublicAdvertisement[] } | { status: 'unavailable' };

/** After a failed request the copy serves up to this age. */
const COPY_MAX_AGE_MS = 120_000;

/** An answer and the time of the service clock now. */
interface Current<T> {
  answer: T;
  nowMs: number;
}

/**
 * The read of 1 public route through its copy. It gives undefined when there is no answer that is
 * young enough. It never rejects. `event`: the log event of a failed request.
 */
function copyOf<T extends { now: string }>(
  event: string,
  fetchAnswer: () => Promise<T>,
): () => Promise<Current<T> | undefined> {
  // The last good answer, and the time of its arrival on the monotonic clock.
  let copy: { answer: T; at: number } | undefined;
  // The request that is in progress: each page that needs an answer waits for the same one.
  let running: Promise<void> | undefined;

  // Never rejects. A failed request leaves the old copy and is not kept.
  async function fetchCopy(): Promise<void> {
    try {
      const answer = await fetchAnswer();
      copy = { answer, at: performance.now() };
    } catch (error) {
      logFailure(event, error);
    } finally {
      running = undefined;
    }
  }

  function copyAgeMs(): number {
    return copy === undefined ? Number.POSITIVE_INFINITY : performance.now() - copy.at;
  }

  return async () => {
    let copySeconds: number;
    try {
      copySeconds = publicDrivesCopySeconds();
    } catch (error) {
      logFailure(event, error);
      return undefined;
    }
    if (copyAgeMs() >= copySeconds * 1000) {
      running ??= fetchCopy();
      await running;
    }
    const age = copyAgeMs();
    if (copy === undefined || age > COPY_MAX_AGE_MS) return undefined;
    return { answer: copy.answer, nowMs: Date.parse(copy.answer.now) + Math.floor(age) };
  };
}

const currentDrives = copyOf('public_drives_failed', fetchPublicDrives);
const currentAdvertisements = copyOf('public_advertisements_failed', fetchPublicAdvertisements);

/**
 * The public drives and the notices at the time of the service clock. 1 load for each page request
 * (cache of React), and 1 request for the pages that load at the same time. Never throws.
 */
export const loadPublicDrives: () => Promise<PublicDrivesView> = cache(async () => {
  const current = await currentDrives();
  if (current === undefined) return { status: 'unavailable' };
  const { answer, nowMs } = current;
  const now = new Date(nowMs);
  const drives = publicDrivesAt(answer.drives, now);
  return { status: 'ok', nowMs, drives, notices: noticesOf(drives, now) };
});

/**
 * R1-103: 1 published advertisement at the time of the service clock. The code from the address is
 * only compared with the codes of the answer: it goes into no request and into no log. The page and
 * its title share 1 load (cache of React). Never throws.
 */
export const loadAdvertisement: (driveCode: string) => Promise<AdvertisementView> = cache(
  async (driveCode: string) => {
    const current = await currentAdvertisements();
    if (current === undefined) return { status: 'unavailable' };
    const { answer, nowMs } = current;
    const facts = answer.advertisements.find((one) => one.driveCode === driveCode);
    if (facts === undefined) return { status: 'not_found' };
    return { status: 'ok', nowMs, advertisement: publicAdvertisementAt(facts, new Date(nowMs)) };
  },
);

/** R1-132: each published advertisement at the time of the service clock. Never throws. */
export async function loadAdvertisements(): Promise<AdvertisementsView> {
  const current = await currentAdvertisements();
  if (current === undefined) return { status: 'unavailable' };
  const now = new Date(current.nowMs);
  return {
    status: 'ok',
    advertisements: current.answer.advertisements.map((facts) => publicAdvertisementAt(facts, now)),
  };
}
