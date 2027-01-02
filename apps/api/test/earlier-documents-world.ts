// R1-172: the world of the documents of an earlier application: the certificate drive of R1-153 with
// 4 codes. FROM and FROM_2 are the earlier drives, TO is the new drive with the switch on, and OFF is
// a drive with the switch off. All values are invented.
import type { DraftView } from '@prb/application';
import { runSummaryCopy } from '@prb/summary';
import { driveDb } from '@prb/test-world';
import type request from 'supertest';
import { expect } from 'vitest';
import type { ApiApp, Row } from './account-world.js';
import { CERT, certDraft, certDrive } from './certificates-world.js';
import { P1, type CandValues } from './draft-world.js';
import type { ProfileWorld } from './profile-world.js';
import { APP, T1, call, readDraft, setClock, submit, type Cand } from './submit-world.js';

export const FROM = CERT;
// Another second letter than FROM: the application numbers of the 2 drives are different.
export const FROM_2 = 't_new_2024';
export const TO = 't_cert_to_2024';
export const OFF = 't_cert_off_2024';

export const P_SC: CandValues = { ...P1, category: 'SC' };
export const SC = 'document.sc_certificate';
export const MADHYAMIK = 'document.madhyamik';

type JsonObject = Record<string, unknown>;

/** 1 entry of the list of the offers. */
export interface Offer {
  slot: string;
  applicationNo: string;
  contentType: string;
  sizeBytes: number;
  details: Record<string, unknown>;
}

/** The drives of the codes and an app with the switch of TO on. */
export async function earlierWorld(
  w: ProfileWorld,
  codes: readonly string[] = [FROM, TO],
  edits: Record<string, (config: JsonObject) => void> = {},
): Promise<ApiApp> {
  setClock(w, T1);
  for (const code of codes) await certDrive(w, code, edits[code]);
  w.configure({ REUSE_DOCUMENTS_DRIVES: TO });
  return w.c();
}

/** The number of a submitted application in an earlier drive, after the copy of the summary. */
export async function submitted(
  w: ProfileWorld,
  c: ApiApp,
  made: Cand & { version: number },
  code: string = FROM,
  copy = true,
): Promise<string> {
  const view = (await readDraft(c, made.cookie, code)).body as DraftView;
  const res = await submit(c, made.cookie, code, {
    version: made.version,
    checklist: view.checklist.map((item) => item.id),
    declaration: true,
    place: 'Kolkata',
  });
  expect(res.status, res.text).toBe(200);
  if (copy) await copySummary(w);
  return (res.body as { applicationNo: string }).applicationNo;
}

export async function copySummary(w: ProfileWorld): Promise<void> {
  const logger = { info: () => undefined, error: () => undefined };
  await runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger });
}

/** A new account with a submitted application in FROM. */
export async function applicant(
  w: ProfileWorld,
  c: ApiApp,
  values: CandValues,
  details: JsonObject | null,
  documents: readonly string[],
  options: { code?: string; made?: Cand } = {},
): Promise<Cand & { applicationNo: string }> {
  const made = await certDraft(w, c, values, details, documents, options);
  const applicationNo = await submitted(w, c, made, options.code);
  return { ...made, applicationNo };
}

export function offers(
  c: ApiApp,
  cookie: string | undefined,
  code: string = TO,
): Promise<request.Response> {
  return call(c, 'get', `${APP(code)}/earlier-documents`, cookie === undefined ? {} : { cookie });
}

/** The offers of a 200 answer. */
export async function offersOf(c: ApiApp, cookie: string, code: string = TO): Promise<Offer[]> {
  const res = await offers(c, cookie, code);
  expect(res.status, res.text).toBe(200);
  return (res.body as { documents: Offer[] }).documents;
}

export function earlierLink(
  c: ApiApp,
  cookie: string | undefined,
  slot: string,
  code: string = TO,
): Promise<request.Response> {
  return call(
    c,
    'get',
    `${APP(code)}/earlier-documents/${slot}/link`,
    cookie === undefined ? {} : { cookie },
  );
}

export function copyEarlier(
  c: ApiApp,
  cookie: string | undefined,
  slot: string,
  body: unknown,
  options: { code?: string; origin?: string | null } = {},
): Promise<request.Response> {
  const { code = TO, ...rest } = options;
  return call(c, 'post', `${APP(code)}/earlier-documents/${slot}/use`, {
    ...(cookie === undefined ? {} : { cookie }),
    body,
    ...rest,
  });
}

/** The application of an account gets the state held or cancelled (as the superuser). */
export async function setState(
  w: ProfileWorld,
  code: string,
  accountId: string,
  state: 'held' | 'cancelled',
): Promise<void> {
  await w.pg.guardOff(driveDb(code), async (client) => {
    const result = await client.query<Row>(
      'update public.application set state = $2 where candidate_id = $1',
      [accountId, state],
    );
    expect(result.rowCount).toBe(1);
  });
}

/** Runs fn while the table of the applications of a drive is locked: each read waits. */
export async function whileLocked<T>(
  w: ProfileWorld,
  code: string,
  fn: () => Promise<T>,
): Promise<T> {
  return w.pg.guardOff(driveDb(code), async (client) => {
    await client.query('begin');
    await client.query('lock table public.application in access exclusive mode');
    try {
      return await fn();
    } finally {
      await client.query('rollback');
    }
  });
}
