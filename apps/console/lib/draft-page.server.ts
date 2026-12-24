// The reads of the pages of a configuration draft (R1-108), in the pattern of readVersion of
// drive-page.server.ts. The console decides no permission: the admin group checks each call.
import 'server-only';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { getDraft, getDraftCheck } from './admin-api.server';
import { DRAFT_ID, type DraftCheckView, type DraftView } from './draft-view';
import { pageCall, type PageRead } from './drive-page.server';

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
