// The reads of the pages of a configuration draft (R1-108), in the pattern of readVersion of
// drive-page.server.ts. The console decides no permission: the admin group checks each call.
import 'server-only';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import type { ShownCheck } from '../components/drive-drafts/CheckResult';
import { getDraft, getDraftCheck, getDraftMatrix, getDraftResults } from './admin-api.server';
import {
  DRAFT_ID,
  placedErrors,
  type DraftCheckView,
  type DraftResultsView,
  type DraftView,
} from './draft-view';
import { loadedValue, pageCall, type PageRead } from './drive-page.server';
import type { DraftMatrixView } from './seat-form';

/** The ID of the path, or notFound() for a text that is not a UUID: no call. */
export function draftIdOfPath(id: string): string {
  return DRAFT_ID.test(id) ? id.toLowerCase() : notFound();
}

/** 1 draft for the page `path`: 1 call for each request (generateMetadata and the page). */
export const readDraft = cache(async (path: string, id: string): Promise<PageRead<DraftView>> => {
  const call = await pageCall(path);
  return { call, loaded: await getDraft(call.token, call.forward, id) };
});

/** The check of the present state of a draft for the page `path`, as readDraft. */
export const readDraftCheck = cache(
  async (path: string, id: string): Promise<PageRead<DraftCheckView>> => {
    const call = await pageCall(path);
    return { call, loaded: await getDraftCheck(call.token, call.forward, id) };
  },
);

/** The check of the state that the page shows. A check with no answer does not hide the draft. */
export async function readShownCheck(path: string, draft: DraftView): Promise<ShownCheck> {
  const { loaded } = await readDraftCheck(path, draft.id);
  if (loaded.status === 'unavailable') return { kind: 'unavailable' };
  const check = loadedValue(loaded, path);
  if (check.revision !== draft.revision) return { kind: 'changed' };
  return { kind: 'result', check, errors: placedErrors(check.errors, draft.basic) };
}

/** The seat matrix of a draft for the page `path`, as readDraft. */
export const readDraftMatrix = cache(
  async (path: string, id: string): Promise<PageRead<DraftMatrixView>> => {
    const call = await pageCall(path);
    return { call, loaded: await getDraftMatrix(call.token, call.forward, id) };
  },
);

/** The changed results of a draft for the page `path`, as readDraft. */
export const readDraftResults = cache(
  async (path: string, id: string): Promise<PageRead<DraftResultsView>> => {
    const call = await pageCall(path);
    return { call, loaded: await getDraftResults(call.token, call.forward, id) };
  },
);
