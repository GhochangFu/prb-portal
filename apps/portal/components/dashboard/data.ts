// The data of the dashboard (R1-97 D-11): the profile, the applications, the drives and the public
// drives start together. Then 1 draft read for the draft of the next action or, when the next action
// is an edit, the count of the edits that are left. A failed request makes only its part fail and
// writes 1 log line with a code. The screen gets counts, names of drives, dates and states: never a value of the profile or an answer
// of the draft.
import {
  missingSectionsOf,
  type DriveListItem,
  type ProfileSection,
  type PublicDrive,
} from '@prb/eligibility';
import type { ProfileView } from '@prb/profile';
import type { ApplicationsResponse } from '@prb/summary/applications-response';
import type { Lang } from '@prb/ui';
import {
  loadApplicationEdit,
  loadApplications,
  loadContactRequest,
  loadDraft,
  loadDrives,
  loadProfile,
  type LoadedDraft,
} from '../../lib/candidate-api.server';
import type { ContactRequestState } from '../../lib/contact-request-view';
import { sectionHref } from '../../lib/drive-paths';
import { logFailure, logFailureCode } from '../../lib/failure-log.server';
import { loadPublicDrives } from '../../lib/public-drives.server';
import { currentSectionOf, stepperStepsOf } from '../apply/steps';
import { nextActionOf } from './next-action';

/** Each session request of the dashboard stops after this time. */
export const DASHBOARD_TIMEOUT_MS = 4000;

const SECTION_COUNT = 5;

export type Part<T> = { status: 'ok'; value: T } | { status: 'failed' };

export interface DashboardData {
  profile: Part<{
    /** As on the profile page: a pending section does not count. */
    complete: number;
    total: 5;
    /** The first section that is missing or pending; null when each section is complete. */
    firstMissing: ProfileSection | null;
    /** 1 or more sections miss a value that the final submit needs. */
    pending: boolean;
  }>;
  applications: Part<ApplicationsResponse['applications']>;
  drives: Part<DriveListItem[]>;
  /** The service clock and the public drives, with the dates of the edit windows. */
  clock: Part<{ nowMs: number; drives: PublicDrive[] }>;
  /** The progress of the draft of the next action; null when the next action is not a draft. */
  draft: Part<{
    driveCode: string;
    done: number;
    total: number;
    nextLabel: string;
    nextHref: string;
  }> | null;
}

type ValueOf<P> = P extends { status: 'ok'; value: infer T } ? T : never;

const FAILED = { status: 'failed' } as const;

/** The log line of a part that failed: an error, or a status of the answer. No value. */
function logPart(part: string, failure: unknown): void {
  if (typeof failure === 'string') logFailureCode('dashboard_part_failed', failure, { part });
  else logFailure('dashboard_part_failed', failure, { part });
}

/** The part of a request. A rejection, or a value that `make` cannot read, makes it `failed`. */
async function partOf<V, T>(
  part: string,
  request: Promise<{ status: 'ok'; value: V } | { status: 'unauthorized' }>,
  make: (value: V) => T,
): Promise<Part<T> | 'unauthorized'> {
  try {
    const loaded = await request;
    if (loaded.status !== 'ok') return 'unauthorized';
    try {
      return { status: 'ok', value: make(loaded.value) };
    } catch {
      logPart(part, 'candidate_api_bad_answer');
    }
  } catch (error) {
    logPart(part, error);
  }
  return FAILED;
}

// loadProfile does not check the form of the answer: an answer with no list of the complete sections throws here.
function progressOf(profile: ProfileView): ValueOf<DashboardData['profile']> {
  const pending = new Set<string>(profile.pendingSections);
  const complete = profile.completeSections.filter((section) => !pending.has(section));
  return {
    complete: complete.length,
    total: SECTION_COUNT,
    firstMissing: missingSectionsOf(complete)[0] ?? null,
    pending: pending.size > 0,
  };
}

function draftPartOf(loaded: LoadedDraft, lang: Lang): DashboardData['draft'] {
  if (loaded.status !== 'ok') {
    logPart('draft', loaded.status);
    return FAILED;
  }
  const view = loaded.value;
  const current = currentSectionOf(view, undefined);
  const steps = stepperStepsOf(view, current, lang);
  return {
    status: 'ok',
    value: {
      driveCode: view.driveCode,
      done: steps.filter((step) => step.state === 'completed').length,
      total: steps.length,
      nextLabel: steps.find((step) => step.current === true)?.name ?? '',
      nextHref: sectionHref(view.driveCode, current, lang),
    },
  };
}

/** true when the candidate has used all the edits. A failed request does not take the link away. */
async function noEditLeft(token: string, driveCode: string): Promise<boolean | 'unauthorized'> {
  try {
    const loaded = await loadApplicationEdit(token, driveCode, DASHBOARD_TIMEOUT_MS);
    if (loaded.status === 'unauthorized') return 'unauthorized';
    if (loaded.status === 'ok') return loaded.value.editsLeft === 0;
    logPart('edit', loaded.status);
  } catch (error) {
    logPart('edit', error);
  }
  return false;
}

/**
 * The applications for a next action that is an edit. The list of the API gives the edit link only
 * while an edit is left (R1-84), but its summary can be some seconds old after an edit. Each check reads a drive
 * database: thus 1 check at a time, and it stops at the first application with an edit left. The
 * links after that one stay, and the page does not show them.
 */
async function withEditLeft(
  token: string,
  parts: Omit<DashboardData, 'draft'>,
  items: ApplicationsResponse['applications'],
): Promise<Omit<DashboardData, 'draft'> | 'unauthorized'> {
  const action = nextActionOf(parts);
  const next = items.find(
    ({ nextAction }) =>
      action.kind === 'edit' && nextAction.kind === 'download' && nextAction.edit === action.href,
  );
  if (next?.nextAction.kind !== 'download') return parts;
  const used = await noEditLeft(token, next.driveCode);
  if (used === 'unauthorized') return used;
  if (!used) return parts;
  const { kind, href } = next.nextAction;
  const value = items.map((item) =>
    item === next ? { ...item, nextAction: { kind, href } } : item,
  );
  return withEditLeft(token, { ...parts, applications: { status: 'ok', value } }, value);
}

async function clockPart(): Promise<DashboardData['clock']> {
  const view = await loadPublicDrives();
  if (view.status !== 'ok') return FAILED;
  return { status: 'ok', value: { nowMs: view.nowMs, drives: view.drives } };
}

/** The open contact change request for the banner (R1-105). Never throws. */
export function loadContactRequestPart(
  token: string | undefined,
): Promise<Part<ContactRequestState> | 'unauthorized'> {
  return partOf(
    'contact_request',
    loadContactRequest(token, DASHBOARD_TIMEOUT_MS),
    (value) => value,
  );
}

/** 'unauthorized' when there is no session or 1 session request gives 401. Never throws. */
export async function loadDashboard(
  token: string | undefined,
  lang: Lang,
): Promise<DashboardData | 'unauthorized'> {
  if (token === undefined || token === '') return 'unauthorized';
  const [profile, applications, drives, clock] = await Promise.all([
    partOf('profile', loadProfile(token, DASHBOARD_TIMEOUT_MS), progressOf),
    partOf(
      'applications',
      loadApplications(token, DASHBOARD_TIMEOUT_MS),
      (value) => value.applications,
    ),
    partOf('drives', loadDrives(token, DASHBOARD_TIMEOUT_MS), (value) => value.drives),
    clockPart(),
  ]);
  if (profile === 'unauthorized' || applications === 'unauthorized' || drives === 'unauthorized') {
    return 'unauthorized';
  }
  const parts = { profile, applications, drives, clock };
  const action = nextActionOf(parts);
  if (action.kind === 'edit' && applications.status === 'ok') {
    const checked = await withEditLeft(token, parts, applications.value);
    return checked === 'unauthorized' ? checked : { ...checked, draft: null };
  }
  if (action.kind !== 'draft') return { ...parts, draft: null };
  try {
    const loaded = await loadDraft(token, action.driveCode, DASHBOARD_TIMEOUT_MS);
    if (loaded.status === 'unauthorized') return 'unauthorized';
    return { ...parts, draft: draftPartOf(loaded, lang) };
  } catch (error) {
    logPart('draft', error);
    return { ...parts, draft: FAILED };
  }
}
