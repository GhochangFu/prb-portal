// The data of the dashboard (R1-97 D-11): the profile, the applications, the drives and the public
// drives start together. Then 1 draft read for the draft of the next action or, when the next action
// is an edit, the count of the edits that are left. A failed request makes only its part fail. The
// screen gets counts, names of drives, dates and states: never a value of the profile or an answer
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
  loadDraft,
  loadDrives,
  loadProfile,
  type LoadedDraft,
} from '../../lib/candidate-api.server';
import { sectionHref } from '../../lib/drive-paths';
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

/** The part of a request. A rejection, or a value that `make` cannot read, makes it `failed`. */
async function partOf<V, T>(
  request: Promise<{ status: 'ok'; value: V } | { status: 'unauthorized' }>,
  make: (value: V) => T,
): Promise<Part<T> | 'unauthorized'> {
  try {
    const loaded = await request;
    return loaded.status === 'ok' ? { status: 'ok', value: make(loaded.value) } : 'unauthorized';
  } catch {
    return FAILED;
  }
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
  if (loaded.status !== 'ok') return FAILED;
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
    return loaded.status === 'ok' && loaded.value.editsLeft === 0;
  } catch {
    return false;
  }
}

/**
 * The applications without the edit link of an application that has no edit left. The list of the
 * API gives the link while the edit window is open, because the summary has no count of the edits.
 */
async function withEditsLeft(
  token: string,
  items: ApplicationsResponse['applications'],
): Promise<ApplicationsResponse['applications'] | 'unauthorized'> {
  const checked = await Promise.all(
    items.map(async (item) => {
      const { nextAction } = item;
      if (nextAction.kind !== 'download' || nextAction.edit === undefined) return item;
      const used = await noEditLeft(token, item.driveCode);
      if (used === 'unauthorized') return used;
      if (!used) return item;
      return { ...item, nextAction: { kind: nextAction.kind, href: nextAction.href } };
    }),
  );
  const valid = checked.filter((item) => item !== 'unauthorized');
  return valid.length < checked.length ? 'unauthorized' : valid;
}

async function clockPart(): Promise<DashboardData['clock']> {
  const view = await loadPublicDrives();
  if (view.status !== 'ok') return FAILED;
  return { status: 'ok', value: { nowMs: view.nowMs, drives: view.drives } };
}

/** 'unauthorized' when there is no session or 1 session request gives 401. Never throws. */
export async function loadDashboard(
  token: string | undefined,
  lang: Lang,
): Promise<DashboardData | 'unauthorized'> {
  if (token === undefined || token === '') return 'unauthorized';
  const [profile, applications, drives, clock] = await Promise.all([
    partOf(loadProfile(token, DASHBOARD_TIMEOUT_MS), progressOf),
    partOf(loadApplications(token, DASHBOARD_TIMEOUT_MS), (value) => value.applications),
    partOf(loadDrives(token, DASHBOARD_TIMEOUT_MS), (value) => value.drives),
    clockPart(),
  ]);
  if (profile === 'unauthorized' || applications === 'unauthorized' || drives === 'unauthorized') {
    return 'unauthorized';
  }
  const parts = { profile, applications, drives, clock };
  const action = nextActionOf(parts);
  if (action.kind === 'edit' && applications.status === 'ok') {
    const value = await withEditsLeft(token, applications.value);
    if (value === 'unauthorized') return value;
    return { ...parts, applications: { status: 'ok', value }, draft: null };
  }
  if (action.kind !== 'draft') return { ...parts, draft: null };
  try {
    const loaded = await loadDraft(token, action.driveCode, DASHBOARD_TIMEOUT_MS);
    if (loaded.status === 'unauthorized') return 'unauthorized';
    return { ...parts, draft: draftPartOf(loaded, lang) };
  } catch {
    return { ...parts, draft: FAILED };
  }
}
