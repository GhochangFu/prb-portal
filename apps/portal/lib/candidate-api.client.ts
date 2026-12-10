'use client';
// The calls of the edit forms in the browser to the candidate group C (planner decision P16). This
// file and lib/candidate-api.server.ts are the only files of the portal that call C. The browser
// sends the session cookie itself (same origin), and nothing is kept in a cache.

export type SaveResult =
  | { status: 'saved' }
  | { status: 'invalid'; fields: { path: string; code: string }[] } // 422 profile_invalid
  | { status: 'aadhaar_invalid' } // 422 aadhaar_invalid
  | { status: 'conflict' } // 409 profile_changed
  | { status: 'unauthorized' } // 401
  | { status: 'failed' }; // each other status, or a network error

export type ProfileSection = 'personal' | 'address' | 'education' | 'languages' | 'aadhaar';

export type MastersPath = 'states' | 'districts' | `districts/${string}/police-stations`;

export interface MasterOption {
  code: string;
  nameEn: string;
  nameBn: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// The fields of a profile_invalid body, or undefined when the body does not have this form.
function fieldsOf(body: unknown): { path: string; code: string }[] | undefined {
  if (!isObject(body) || !Array.isArray(body.fields)) return undefined;
  const fields: { path: string; code: string }[] = [];
  for (const item of body.fields as unknown[]) {
    if (!isObject(item) || typeof item.path !== 'string' || typeof item.code !== 'string') {
      return undefined;
    }
    fields.push({ path: item.path, code: item.code });
  }
  return fields;
}

async function errorOf(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown;
  } catch {
    return undefined;
  }
}

/** PUT /candidate/v1/profile/<section> with the JSON body. */
export async function saveSection(section: ProfileSection, body: unknown): Promise<SaveResult> {
  try {
    const res = await fetch(`/candidate/v1/profile/${section}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status === 200) return { status: 'saved' };
    if (res.status === 401) return { status: 'unauthorized' };
    if (res.status === 409) return { status: 'conflict' };
    if (res.status === 422) {
      const error = await errorOf(res);
      if (isObject(error) && error.error === 'aadhaar_invalid')
        return { status: 'aadhaar_invalid' };
      const fields =
        isObject(error) && error.error === 'profile_invalid' ? fieldsOf(error) : undefined;
      if (fields !== undefined) return { status: 'invalid', fields };
    }
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

function isMasterOption(value: unknown): value is MasterOption {
  return (
    isObject(value) &&
    typeof value.code === 'string' &&
    typeof value.nameEn === 'string' &&
    typeof value.nameBn === 'string'
  );
}

/** GET /candidate/v1/masters/<path>: the active rows. Each error gives undefined. */
export async function loadMasters(path: MastersPath): Promise<MasterOption[] | undefined> {
  try {
    const res = await fetch(`/candidate/v1/masters/${path}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status !== 200) return undefined;
    const body = (await res.json()) as unknown;
    if (!Array.isArray(body)) return undefined;
    const items = body as unknown[];
    if (!items.every(isMasterOption)) return undefined;
    return items.map(({ code, nameEn, nameBn }) => ({ code, nameEn, nameBn }));
  } catch {
    return undefined;
  }
}

export type DraftStartResult =
  | { status: 'started' }
  | { status: 'refused'; code: 'drive_not_open' | 'profile_incomplete' | 'not_eligible' }
  | { status: 'unauthorized' }
  | { status: 'failed' };

const START_REFUSALS = ['drive_not_open', 'profile_incomplete', 'not_eligible'] as const;

/** The path of the draft of a drive (R1-14). */
function draftPath(driveCode: string): string {
  return `/candidate/v1/drives/${encodeURIComponent(driveCode)}/application`;
}

/** POST /candidate/v1/drives/<code>/application with the body {}. 200 and 201 give `started`. */
export async function startDraft(driveCode: string): Promise<DraftStartResult> {
  try {
    const res = await fetch(draftPath(driveCode), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status === 200 || res.status === 201) return { status: 'started' };
    if (res.status === 401) return { status: 'unauthorized' };
    if (res.status === 409) {
      const error = await errorOf(res);
      const code = START_REFUSALS.find((item) => isObject(error) && error.error === item);
      if (code !== undefined) return { status: 'refused', code };
    }
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}
