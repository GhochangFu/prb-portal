// The public drives and the notices of the home page (R1-97 D-7). The portal keeps the last good
// answer of GET /candidate/v1/public/drives in the memory of the process: it has only public facts,
// and no value of a visitor goes into the request or into the copy. The state of each drive and the
// notices are made again for each page from the time of the answer and the time since then, so a
// copy never says "open" for a closed drive. The clock of the portal server is not used.
import 'server-only';
import {
  noticesOf,
  publicDrivesAt,
  type PublicDrive,
  type PublicDrivesResponse,
  type PublicNotice,
} from '@prb/eligibility';
import { cache } from 'react';
import { fetchPublicDrives } from './candidate-api.server';
import { publicDrivesCopySeconds } from './portal-env';

export type PublicDrivesView =
  | { status: 'ok'; nowMs: number; drives: PublicDrive[]; notices: PublicNotice[] }
  | { status: 'unavailable' };

/** After a failed request the copy serves up to this age. */
const COPY_MAX_AGE_MS = 120_000;

// The last good answer, and the time of its arrival on the monotonic clock.
let copy: { answer: PublicDrivesResponse; at: number } | undefined;
// The request that is in progress: each page that needs an answer waits for the same one.
let running: Promise<void> | undefined;

// A code with no value: the text of an error can have a URL or a part of a body.
function codeOf(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/^candidate_api_[a-z0-9_]+$/.test(message)) return message;
  const setting = /^([A-Z_]+) must be /.exec(message)?.[1];
  if (setting !== undefined) return `setting_${setting}`;
  return error instanceof TypeError ? 'candidate_api_network' : 'candidate_api_other';
}

// 1 JSON line on standard output.
function logFailure(error: unknown): void {
  const line = {
    time: new Date().toISOString(),
    event: 'public_drives_failed',
    code: codeOf(error),
  };
  process.stdout.write(`${JSON.stringify(line)}\n`);
}

// Never rejects. A failed request leaves the old copy and is not kept.
async function fetchCopy(): Promise<void> {
  try {
    const answer = await fetchPublicDrives();
    copy = { answer, at: performance.now() };
  } catch (error) {
    logFailure(error);
  } finally {
    running = undefined;
  }
}

function copyAgeMs(): number {
  return copy === undefined ? Number.POSITIVE_INFINITY : performance.now() - copy.at;
}

async function load(): Promise<PublicDrivesView> {
  let copySeconds: number;
  try {
    copySeconds = publicDrivesCopySeconds();
  } catch (error) {
    logFailure(error);
    return { status: 'unavailable' };
  }
  if (copyAgeMs() >= copySeconds * 1000) {
    running ??= fetchCopy();
    await running;
  }
  const age = copyAgeMs();
  if (copy === undefined || age > COPY_MAX_AGE_MS) return { status: 'unavailable' };
  const nowMs = Date.parse(copy.answer.now) + Math.floor(age);
  const now = new Date(nowMs);
  const drives = publicDrivesAt(copy.answer.drives, now);
  return { status: 'ok', nowMs, drives, notices: noticesOf(drives, now) };
}

/**
 * The public drives and the notices at the time of the service clock. 1 load for each page request
 * (cache of React), and 1 request for the pages that load at the same time. Never throws.
 */
export const loadPublicDrives: () => Promise<PublicDrivesView> = cache(load);
