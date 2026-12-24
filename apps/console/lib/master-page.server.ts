// The reads of the master data pages (R1-107), in the pattern of drive-page.server.ts: the values of
// the path, 1 row for a page, and the options of a select. The console decides no permission: the
// admin group checks each call.
import 'server-only';
import { headers } from 'next/headers';
import { forbidden, notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { getMasterOptions, getMasterRow, type Loaded, type MeView } from './admin-api.server';
import { pageCall, type PageCall, type PageRead } from './drive-page.server';
import {
  MASTER_LIST_META,
  masterListOf,
  masterOptionsOf,
  type MasterDetailAnswer,
  type MasterListKey,
  type MasterOption,
} from './master-view';
import { endedPath } from './session-ended';
import { staffOfRequest } from './staff-context';

/** The staff member that proxy.ts read (only to choose the controls), also with no call to make. */
export async function staffOfPage(): Promise<MeView | undefined> {
  const requestHeaders = await headers();
  return staffOfRequest((name) => requestHeaders.get(name));
}

/** The list of the path, or notFound(). */
export function listOfPath(value: string): MasterListKey {
  return masterListOf(value) ?? notFound();
}

/** The list and the code of the path, or notFound() for a code of a bad form: no call. */
export function rowOfPath(params: { list: string; code: string }): {
  list: MasterListKey;
  code: string;
} {
  const list = listOfPath(params.list);
  if (!MASTER_LIST_META[list].codePattern.test(params.code)) notFound();
  return { list, code: params.code };
}

/** 1 row for the page `path`: 1 call for each request (generateMetadata and the page). */
export const readMasterRow = cache(
  async (
    path: string,
    list: MasterListKey,
    code: string,
  ): Promise<PageRead<MasterDetailAnswer>> => {
    const call = await pageCall(path);
    return { call, loaded: await getMasterRow(list, code, call) };
  },
);

/**
 * The value of an answer, or undefined when the admin group gives no answer that the page knows
 * (the page then shows the notice MasterUnavailable). 401: the sign-in after an ended session; 403:
 * the 403 page; 404: the not-found page.
 */
export function masterValue<T>(loaded: Loaded<T>, path: string): T | undefined {
  if (loaded.status === 'ok') return loaded.value;
  if (loaded.status === 'unauthorized') redirect(endedPath(path));
  if (loaded.status === 'forbidden') forbidden();
  if (loaded.status === 'not_found') notFound();
  return undefined;
}

/**
 * The options of a select (planner decision P15). null: more than 100 rows, or no answer: the form
 * then has a field for the code, so the work does not stop.
 */
export async function masterSelectOf(
  list: MasterListKey,
  filter: { active?: true },
  call: PageCall,
  path: string,
): Promise<MasterOption[] | null> {
  const rows = masterValue(await getMasterOptions(list, filter, call), path) ?? null;
  return rows === null ? null : masterOptionsOf(rows);
}
