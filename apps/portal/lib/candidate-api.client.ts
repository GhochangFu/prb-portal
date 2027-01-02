'use client';
// The calls of the edit forms in the browser to the candidate group C (planner decision P16). This
// file and lib/candidate-api.server.ts are the only files of the portal that call C. The browser
// sends the session cookie itself (same origin), and nothing is kept in a cache.
import {
  parseDraftView,
  type DeclarationId,
  type DraftView,
  type FieldIssue,
} from '@prb/application/form';
import type { ProfileSection as MissingSection } from '@prb/eligibility';
import { UPLOADS_STEP } from './drive-paths';
import { isEditRefusal, type EditAnswer } from './edit-messages';
import { parseEditView, type EditView } from './edit-view';
import { missingSectionsOf, sectionsToComplete } from './profile-sections';

export type SaveResult =
  // R1-93 (owner answer Q9 b): category is the category of personal in the answer, when the answer
  // has one. R1-152: profileComplete is true when no section is left to complete. No other value of
  // the answer is read.
  | { status: 'saved'; category?: string | null; profileComplete?: boolean }
  | { status: 'invalid'; fields: { path: string; code: string }[] } // 422 profile_invalid
  | { status: 'aadhaar_invalid' } // 422 aadhaar_invalid
  | { status: 'conflict' } // 409 profile_changed
  | { status: 'identity_locked' } // 409 identity_locked (R1-152)
  | { status: 'drive_unavailable' } // 503 drive_unavailable (R1-152)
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

// The category of personal in a profile view, or undefined when the value has no such key.
function categoryOf(view: unknown): string | null | undefined {
  if (!isObject(view) || !isObject(view.personal)) return undefined;
  const category = view.personal.category;
  return typeof category === 'string' || category === null ? category : undefined;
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
    if (res.status === 200) {
      const view = await errorOf(res);
      const category = categoryOf(view);
      return {
        status: 'saved',
        ...(category === undefined ? {} : { category }),
        ...(isObject(view) && sectionsToComplete(view).length === 0
          ? { profileComplete: true }
          : {}),
      };
    }
    if (res.status === 401) return { status: 'unauthorized' };
    if (res.status === 409 || res.status === 503) {
      const error = await errorOf(res);
      const code = isObject(error) ? error.error : undefined;
      if (res.status === 409) {
        return { status: code === 'identity_locked' ? 'identity_locked' : 'conflict' };
      }
      return { status: code === 'drive_unavailable' ? 'drive_unavailable' : 'failed' };
    }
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
  /**
   * step: the step the page goes to (a section ID or UPLOADS_STEP); null when parseDraftView
   * refuses the body.
   */
  | { status: 'started'; step: string | null }
  | { status: 'refused'; code: 'drive_not_open' | 'profile_incomplete' | 'not_eligible' }
  | { status: 'unauthorized' }
  | { status: 'unavailable' } // 503 drive_unavailable (R1-14 review nit 1)
  | { status: 'failed' };

// 503 drive_unavailable: the database of the drive does not answer; try again later.
function isDriveUnavailable(status: number, body: unknown): boolean {
  return status === 503 && isObject(body) && body.error === 'drive_unavailable';
}

const START_REFUSALS = ['drive_not_open', 'profile_incomplete', 'not_eligible'] as const;

/** The path of the draft of a drive (R1-14). */
function draftPath(driveCode: string): string {
  return `/candidate/v1/drives/${encodeURIComponent(driveCode)}/application`;
}

/**
 * POST /candidate/v1/drives/<code>/application with the body {}. 201 (a new draft) gives `started`
 * with the first section of the view of the answer (R1-59 W3). 200 (the draft exists already, e.g.
 * from a second tab) gives the first section that is not complete, or UPLOADS_STEP when each
 * section is complete (R1-59 review, owner answer of 2026-12-15).
 */
export async function startDraft(driveCode: string): Promise<DraftStartResult> {
  try {
    const res = await fetch(draftPath(driveCode), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status === 200 || res.status === 201) {
      const view = parseDraftView(await errorOf(res));
      if (view === null) return { status: 'started', step: null };
      if (res.status === 201) return { status: 'started', step: view.form.sections[0]?.id ?? null };
      const open = view.sections.find((section) => section.state !== 'complete');
      return { status: 'started', step: open?.id ?? UPLOADS_STEP };
    }
    if (res.status === 401) return { status: 'unauthorized' };
    if (res.status === 409) {
      const error = await errorOf(res);
      const code = START_REFUSALS.find((item) => isObject(error) && error.error === item);
      if (code !== undefined) return { status: 'refused', code };
    }
    if (res.status === 503 && isDriveUnavailable(503, await errorOf(res))) {
      return { status: 'unavailable' };
    }
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

export type DraftSaveResult =
  | { status: 'saved'; view: DraftView }
  | { status: 'invalid'; fields: FieldIssue[] } // 422 draft_invalid
  | { status: 'too_large' } // 422 draft_too_large (R1-14 review) or 413 (R1-59 review)
  | { status: 'changed' } // 409 draft_changed
  | { status: 'closed' } // 409 drive_not_open
  | { status: 'profile_incomplete'; missingSections: MissingSection[] } // 409 profile_incomplete
  | { status: 'submitted' } // 409 application_submitted (R1-16 lead decision L7)
  | { status: 'unauthorized' }
  | { status: 'unavailable' } // 503 drive_unavailable (R1-14 review nit 1)
  | { status: 'failed' };

const PARAM_KEYS = ['min', 'max', 'decimals', 'ruleId', 'day'];

function isIssue(item: unknown): item is FieldIssue {
  if (!isObject(item) || !isObject(item.params)) return false;
  const params = item.params;
  return (
    typeof item.path === 'string' &&
    typeof item.fieldId === 'string' &&
    typeof item.code === 'string' &&
    Object.keys(params).every(
      (key) =>
        PARAM_KEYS.includes(key) &&
        (typeof params[key] === 'number' || typeof params[key] === 'string'),
    )
  );
}

// The items of a draft_invalid body, or undefined when the body does not have this form.
function issuesOf(body: unknown): FieldIssue[] | undefined {
  if (!isObject(body) || body.error !== 'draft_invalid' || !Array.isArray(body.fields)) {
    return undefined;
  }
  const fields: unknown[] = body.fields;
  return fields.length > 0 && fields.every(isIssue) ? fields : undefined;
}

/** PUT /candidate/v1/drives/<code>/application/sections/<sectionId>. */
export async function saveDraftSection(
  driveCode: string,
  sectionId: string,
  body: { version: number; values: Record<string, unknown> },
): Promise<DraftSaveResult> {
  try {
    const res = await fetch(`${draftPath(driveCode)}/sections/${encodeURIComponent(sectionId)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version: body.version, values: body.values }),
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status === 401) return { status: 'unauthorized' };
    const answer = await errorOf(res);
    if (res.status === 200) {
      const view = parseDraftView(answer);
      return view === null ? { status: 'failed' } : { status: 'saved', view };
    }
    // 413: the body is larger than the limit of the API; the same text as draft_too_large (R1-59
    // review, owner answer of 2026-12-15).
    if (res.status === 413) return { status: 'too_large' };
    if (res.status === 422) {
      if (isObject(answer) && answer.error === 'draft_too_large') return { status: 'too_large' };
      const fields = issuesOf(answer);
      return fields === undefined ? { status: 'failed' } : { status: 'invalid', fields };
    }
    if (res.status === 409 && isObject(answer)) {
      if (answer.error === 'draft_changed') return { status: 'changed' };
      if (answer.error === 'drive_not_open') return { status: 'closed' };
      if (answer.error === 'application_submitted') return { status: 'submitted' };
      if (answer.error === 'profile_incomplete') {
        return { status: 'profile_incomplete', missingSections: missingSectionsOf(answer) };
      }
    }
    if (isDriveUnavailable(res.status, answer)) return { status: 'unavailable' };
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

export interface UploadLink {
  uploadId: string;
  slot: string;
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export type UploadLinkResult =
  | { status: 'ok'; link: UploadLink }
  | { status: 'invalid'; code: string; params: Record<string, unknown> } // 422 file_invalid
  | {
      status: 'refused';
      code:
        | 'drive_not_open'
        | 'document_not_needed'
        | 'too_many_uploads'
        | 'slot_not_found'
        | 'application_submitted';
    }
  | { status: 'unauthorized' }
  | { status: 'unavailable' } // 503 storage_unavailable or drive_unavailable
  | { status: 'network' } // the request did not get an answer
  | { status: 'failed' };

export type UploadConfirmResult =
  | { status: 'ok'; view: DraftView }
  | { status: 'invalid'; code: string; params: Record<string, unknown> }
  | {
      status: 'refused';
      code: 'draft_changed' | 'drive_not_open' | 'upload_expired' | 'application_submitted';
    }
  | { status: 'unauthorized' }
  | { status: 'unavailable' }
  | { status: 'network' } // the request did not get an answer
  | { status: 'failed' };

const LINK_REFUSALS = [
  'drive_not_open',
  'document_not_needed',
  'too_many_uploads',
  'slot_not_found',
  'application_submitted',
] as const;
const CONFIRM_REFUSALS = [
  'draft_changed',
  'drive_not_open',
  'upload_expired',
  'application_submitted',
] as const;

function isUploadLink(value: unknown): value is UploadLink {
  if (!isObject(value) || !isObject(value.headers)) return false;
  return (
    typeof value.uploadId === 'string' &&
    typeof value.slot === 'string' &&
    value.method === 'PUT' &&
    typeof value.url === 'string' &&
    typeof value.expiresAt === 'string' &&
    Object.values(value.headers).every((item) => typeof item === 'string')
  );
}

function isUnavailable(status: number, body: unknown): boolean {
  return (
    status === 503 &&
    isObject(body) &&
    (body.error === 'storage_unavailable' || body.error === 'drive_unavailable')
  );
}

// The code and the params of a 422 file_invalid body, or undefined for another shape.
function invalidOf(body: unknown): { code: string; params: Record<string, unknown> } | undefined {
  if (!isObject(body) || body.error !== 'file_invalid' || typeof body.code !== 'string') {
    return undefined;
  }
  return { code: body.code, params: isObject(body.params) ? body.params : {} };
}

/** The refusal code of a body, when it is in the list. */
function refusalOf<T extends string>(body: unknown, codes: readonly T[]): T | undefined {
  return codes.find((code) => isObject(body) && body.error === code);
}

/** POST /candidate/v1/drives/<code>/application/files: the link for 1 PUT to the storage. */
export async function requestUploadLink(
  driveCode: string,
  body: { slot: string; contentType: string; sizeBytes: number; sha256: string },
): Promise<UploadLinkResult> {
  let res: Response;
  try {
    res = await fetch(`${draftPath(driveCode)}/files`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        slot: body.slot,
        contentType: body.contentType,
        sizeBytes: body.sizeBytes,
        sha256: body.sha256,
      }),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { status: 'network' };
  }
  try {
    if (res.status === 401) return { status: 'unauthorized' };
    const answer = await errorOf(res);
    if (res.status === 201) {
      if (!isUploadLink(answer)) return { status: 'failed' };
      const { uploadId, slot, method, url, headers, expiresAt } = answer;
      return { status: 'ok', link: { uploadId, slot, method, url, headers, expiresAt } };
    }
    if (res.status === 422) {
      const invalid = invalidOf(answer);
      return invalid === undefined ? { status: 'failed' } : { status: 'invalid', ...invalid };
    }
    if (res.status === 404 || res.status === 409 || res.status === 429) {
      const code = refusalOf(answer, LINK_REFUSALS);
      if (code !== undefined) return { status: 'refused', code };
    }
    if (isUnavailable(res.status, answer)) return { status: 'unavailable' };
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

/** POST /candidate/v1/drives/<code>/application/files/<uploadId>/confirm with the draft version. */
export async function confirmUpload(
  driveCode: string,
  uploadId: string,
  version: number,
): Promise<UploadConfirmResult> {
  let res: Response;
  try {
    res = await fetch(`${draftPath(driveCode)}/files/${encodeURIComponent(uploadId)}/confirm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version }),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { status: 'network' };
  }
  try {
    if (res.status === 401) return { status: 'unauthorized' };
    const answer = await errorOf(res);
    if (res.status === 200) {
      const view = parseDraftView(answer);
      return view === null ? { status: 'failed' } : { status: 'ok', view };
    }
    if (res.status === 422) {
      const invalid = invalidOf(answer);
      return invalid === undefined ? { status: 'failed' } : { status: 'invalid', ...invalid };
    }
    if (res.status === 409) {
      const code = refusalOf(answer, CONFIRM_REFUSALS);
      if (code !== undefined) return { status: 'refused', code };
    }
    if (isUnavailable(res.status, answer)) return { status: 'unavailable' };
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

/** A document of an earlier application that the draft can use (R1-172). */
export interface EarlierOffer {
  slot: string;
  applicationNo: string;
  contentType: string;
  details: Record<string, unknown>;
}

const EARLIER_REFUSALS = [
  'earlier_document_changed',
  'draft_changed',
  'drive_not_open',
  'application_submitted',
  'too_many_uploads',
] as const;

export type EarlierUseResult =
  | { status: 'ok'; view: DraftView }
  | { status: 'refused'; code: (typeof EARLIER_REFUSALS)[number] }
  | { status: 'gone' } // the document cannot be used: 404 or 422
  | { status: 'password_protected' } // 422 file_invalid: the PDF needs a password (R1-174)
  | { status: 'unauthorized' }
  | { status: 'unavailable' }
  | { status: 'network' }
  | { status: 'failed' };

const earlierPath = (driveCode: string): string => `${draftPath(driveCode)}/earlier-documents`;

/** GET .../earlier-documents: the documents, or [] for each error (the page shows no box). */
export async function loadEarlierDocuments(driveCode: string): Promise<EarlierOffer[]> {
  try {
    const res = await fetch(earlierPath(driveCode), {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status !== 200) return [];
    const answer = await errorOf(res);
    if (!isObject(answer) || !Array.isArray(answer.documents)) return [];
    return answer.documents.flatMap((item: unknown): EarlierOffer[] => {
      if (!isObject(item) || !isObject(item.details)) return [];
      const { slot, applicationNo, contentType, details } = item;
      return typeof slot === 'string' &&
        typeof applicationNo === 'string' &&
        typeof contentType === 'string'
        ? [{ slot, applicationNo, contentType, details }]
        : [];
    });
  } catch {
    return [];
  }
}

/** GET .../earlier-documents/<slot>/link: the read link and the number of its application. */
export async function loadEarlierLink(
  driveCode: string,
  slot: string,
): Promise<{ url: string; applicationNo: string } | 'gone' | undefined> {
  try {
    const res = await fetch(`${earlierPath(driveCode)}/${encodeURIComponent(slot)}/link`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status === 404) return 'gone';
    if (res.status !== 200) return undefined;
    const answer = await errorOf(res);
    return isObject(answer) &&
      typeof answer.url === 'string' &&
      typeof answer.applicationNo === 'string'
      ? { url: answer.url, applicationNo: answer.applicationNo }
      : undefined;
  } catch {
    return undefined;
  }
}

/** POST .../earlier-documents/<slot>/use: the file and its details go into the draft. */
export async function applyEarlierDocument(
  driveCode: string,
  slot: string,
  body: { version: number; applicationNo: string },
): Promise<EarlierUseResult> {
  let res: Response;
  try {
    res = await fetch(`${earlierPath(driveCode)}/${encodeURIComponent(slot)}/use`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version: body.version, applicationNo: body.applicationNo }),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { status: 'network' };
  }
  try {
    if (res.status === 401) return { status: 'unauthorized' };
    const answer = await errorOf(res);
    if (res.status === 200) {
      const view = parseDraftView(answer);
      return view === null ? { status: 'failed' } : { status: 'ok', view };
    }
    if (
      res.status === 422 &&
      isObject(answer) &&
      answer.error === 'file_invalid' &&
      answer.code === 'password_protected'
    ) {
      return { status: 'password_protected' };
    }
    if (res.status === 404 || res.status === 422) return { status: 'gone' };
    if (res.status === 409 || res.status === 429) {
      const code = refusalOf(answer, EARLIER_REFUSALS);
      if (code !== undefined) return { status: 'refused', code };
    }
    if (isUnavailable(res.status, answer)) return { status: 'unavailable' };
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

const FILE_LOAD_TIMEOUT_MS = 30_000;

/**
 * The bytes of a signed link of the file store (R1-153), or undefined. The store gets no cookie and
 * no address of the page, and no cache of the browser keeps the file.
 */
export async function loadStoredFile(url: string): Promise<Blob | undefined> {
  try {
    const res = await fetch(url, {
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(FILE_LOAD_TIMEOUT_MS),
    });
    return res.status === 200 ? await res.blob() : undefined;
  } catch {
    return undefined;
  }
}

/** GET /candidate/v1/drives/<code>/application/files/<slot>/link: the read link (the url), or undefined. */
export async function loadFileLink(driveCode: string, slot: string): Promise<string | undefined> {
  try {
    const res = await fetch(`${draftPath(driveCode)}/files/${encodeURIComponent(slot)}/link`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status !== 200) return undefined;
    const answer = await errorOf(res);
    return isObject(answer) && typeof answer.url === 'string' ? answer.url : undefined;
  } catch {
    return undefined;
  }
}

export type SubmitResult =
  | { status: 'submitted'; view: DraftView }
  | { status: 'profile_incomplete'; missingSections: MissingSection[] }
  | { status: 'section_incomplete'; sections: string[] }
  | { status: 'upload_incomplete'; slots: string[] }
  | { status: 'upload_declarations_missing'; declarations: string[] }
  | { status: 'checklist_not_ticked'; items: string[] }
  | {
      status: 'refused';
      code:
        | 'drive_not_open'
        | 'draft_changed'
        | 'profile_changed'
        | 'not_eligible'
        | 'declaration_not_ticked'
        | 'place_required'
        | 'place_too_long'
        | 'place_invalid'
        | 'draft_pdf_not_confirmed';
    }
  | { status: 'unauthorized' }
  | { status: 'unavailable' } // 503 drive_unavailable
  | { status: 'failed' };

const SUBMIT_REFUSALS = [
  'drive_not_open',
  'draft_changed',
  'profile_changed',
  'not_eligible',
  'declaration_not_ticked',
  'place_required',
  'place_too_long',
  'place_invalid',
  'draft_pdf_not_confirmed',
] as const;

/** The list of texts of a key of a body, or undefined when it is not a list of texts. */
function textsOf(body: Readonly<Record<string, unknown>>, key: string): string[] | undefined {
  const list: unknown = body[key];
  if (!Array.isArray(list)) return undefined;
  const items: unknown[] = list;
  return items.every((item): item is string => typeof item === 'string') ? items : undefined;
}

// The result of a 409 or 422 body of the submit. A list key that is not a list of texts gives
// failed.
function submitRefusalOf(body: unknown): SubmitResult {
  if (!isObject(body)) return { status: 'failed' };
  const listed = (key: string, make: (items: string[]) => SubmitResult): SubmitResult => {
    const items = textsOf(body, key);
    return items === undefined ? { status: 'failed' } : make(items);
  };
  switch (body.error) {
    case 'profile_incomplete':
      return listed('missingSections', () => ({
        status: 'profile_incomplete',
        missingSections: missingSectionsOf(body),
      }));
    case 'section_incomplete':
      return listed('sections', (sections) => ({ status: 'section_incomplete', sections }));
    case 'upload_incomplete':
      return listed('slots', (slots) => ({ status: 'upload_incomplete', slots }));
    case 'upload_declarations_missing':
      return listed('declarations', (declarations) => ({
        status: 'upload_declarations_missing',
        declarations,
      }));
    case 'checklist_not_ticked':
      return listed('items', (items) => ({ status: 'checklist_not_ticked', items }));
    default: {
      const code = refusalOf(body, SUBMIT_REFUSALS);
      return code === undefined ? { status: 'failed' } : { status: 'refused', code };
    }
  }
}

/** POST /candidate/v1/drives/<code>/application/submit: the final submit (R1-16). */
export async function submitApplication(
  driveCode: string,
  body: {
    version: number;
    checklist: string[];
    declaration: boolean;
    place: string;
    language: 'en' | 'bn';
    /** The digest of the checklist values that the preview shows (owner decision OQ6). */
    checklistDigest: string;
  },
): Promise<SubmitResult> {
  try {
    const res = await fetch(`${draftPath(driveCode)}/submit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        version: body.version,
        checklist: body.checklist,
        declaration: body.declaration,
        place: body.place,
        language: body.language,
        checklistDigest: body.checklistDigest,
      }),
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status === 401) return { status: 'unauthorized' };
    const answer = await errorOf(res);
    if (res.status === 200) {
      const view = parseDraftView(answer);
      return view === null ? { status: 'failed' } : { status: 'submitted', view };
    }
    if (res.status === 409 || res.status === 422) return submitRefusalOf(answer);
    if (isDriveUnavailable(res.status, answer)) return { status: 'unavailable' };
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

/** The draft PDF of the candidate (R1-153): the answer of the routes ask, state and confirm. */
export interface DraftPdfState {
  id: string;
  state: 'requested' | 'made' | 'failed';
  /** The candidate can confirm the page in place of the PDF. */
  fallbackAllowed: boolean;
  opened: boolean;
  confirmed: boolean;
}

/** The answer of the request for a draft PDF: its state, or a refusal as at the submit. */
export type DraftPdfAskResult =
  { status: 'ok'; draft: DraftPdfState } | Exclude<SubmitResult, { status: 'submitted' }>;

function draftPdfStateOf(body: unknown): DraftPdfState | undefined {
  if (!isObject(body)) return undefined;
  const { id, state, fallbackAllowed, opened, confirmed } = body;
  if (typeof id !== 'string' || typeof fallbackAllowed !== 'boolean') return undefined;
  if (typeof opened !== 'boolean' || typeof confirmed !== 'boolean') return undefined;
  if (state !== 'requested' && state !== 'made' && state !== 'failed') return undefined;
  return { id, state, fallbackAllowed, opened, confirmed };
}

function postDraftPdf(path: string, body: object): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    cache: 'no-store',
  });
}

/** POST /candidate/v1/drives/<code>/application/draft-pdf: the draft PDF of the answers now. */
export async function askDraftPdf(
  driveCode: string,
  body: { version: number; place: string; language: 'en' | 'bn' },
): Promise<DraftPdfAskResult> {
  try {
    const { version, place, language } = body;
    const res = await postDraftPdf(`${draftPath(driveCode)}/draft-pdf`, {
      version,
      place,
      language,
    });
    if (res.status === 401) return { status: 'unauthorized' };
    const answer = await errorOf(res);
    if (res.status === 200) {
      const draft = draftPdfStateOf(answer);
      return draft === undefined ? { status: 'failed' } : { status: 'ok', draft };
    }
    if (res.status === 409 || res.status === 422) {
      // Submitted in another window: the page loads again and shows the application.
      if (refusalOf(answer, ['application_submitted'] as const) !== undefined) {
        return { status: 'refused', code: 'draft_changed' };
      }
      const refusal = submitRefusalOf(answer);
      return refusal.status === 'submitted' ? { status: 'failed' } : refusal;
    }
    if (isDriveUnavailable(res.status, answer)) return { status: 'unavailable' };
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

/** GET …/draft-pdf/<id>: the state; `gone`: replaced or removed; undefined: no answer. */
export async function readDraftPdf(
  driveCode: string,
  id: string,
): Promise<DraftPdfState | 'gone' | undefined> {
  try {
    const res = await fetch(`${draftPath(driveCode)}/draft-pdf/${encodeURIComponent(id)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status === 404) {
      const code = refusalOf(await errorOf(res), ['draft_pdf_not_found'] as const);
      return code === undefined ? undefined : 'gone';
    }
    return res.status === 200 ? draftPdfStateOf(await errorOf(res)) : undefined;
  } catch {
    return undefined;
  }
}

/** POST …/draft-pdf/<id>/open: the signed link (60 s), or undefined. */
export async function openDraftPdf(driveCode: string, id: string): Promise<string | undefined> {
  try {
    const path = `${draftPath(driveCode)}/draft-pdf/${encodeURIComponent(id)}/open`;
    const res = await postDraftPdf(path, {});
    if (res.status !== 200) return undefined;
    const answer = await errorOf(res);
    return isObject(answer) && typeof answer.url === 'string' ? answer.url : undefined;
  } catch {
    return undefined;
  }
}

/** POST …/draft-pdf/<id>/confirm: the tick of the candidate. The state, or undefined. */
export async function confirmDraftPdf(
  driveCode: string,
  id: string,
  kind: 'pdf' | 'preview',
): Promise<DraftPdfState | undefined> {
  try {
    const path = `${draftPath(driveCode)}/draft-pdf/${encodeURIComponent(id)}/confirm`;
    const res = await postDraftPdf(path, { kind });
    return res.status === 200 ? draftPdfStateOf(await errorOf(res)) : undefined;
  } catch {
    return undefined;
  }
}

export type DeclarationSaveResult =
  | { status: 'ok'; view: DraftView }
  | { status: 'refused'; code: 'draft_changed' | 'declaration_outdated' | 'drive_not_open' }
  | { status: 'profile_incomplete'; missingSections: MissingSection[] } // 409 profile_incomplete
  | { status: 'unauthorized' }
  | { status: 'failed' }; // each other answer, and a request with no answer

const DECLARATION_REFUSALS = ['draft_changed', 'declaration_outdated', 'drive_not_open'] as const;

/**
 * PUT /candidate/v1/drives/<code>/application/declarations/<id> (R1-60, lead decision L2): a tick
 * (`ticked` true) stores the declaration, an untick removes it. The body has exactly the 4 keys.
 */
export async function saveDeclaration(
  driveCode: string,
  id: DeclarationId,
  body: { version: number; textVersion: number; lang: 'en' | 'bn'; ticked: boolean },
): Promise<DeclarationSaveResult> {
  try {
    const res = await fetch(`${draftPath(driveCode)}/declarations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        version: body.version,
        textVersion: body.textVersion,
        lang: body.lang,
        ticked: body.ticked,
      }),
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status === 401) return { status: 'unauthorized' };
    const answer = await errorOf(res);
    if (res.status === 200) {
      const view = parseDraftView(answer);
      return view === null ? { status: 'failed' } : { status: 'ok', view };
    }
    if (res.status === 409) {
      if (isObject(answer) && answer.error === 'profile_incomplete') {
        return { status: 'profile_incomplete', missingSections: missingSectionsOf(answer) };
      }
      const code = refusalOf(answer, DECLARATION_REFUSALS);
      if (code !== undefined) return { status: 'refused', code };
    }
    return { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

/**
 * The answer of the download route of the application PDF with no redirect (R1-17 planner
 * decision P13): its type and status ('opaqueredirect' for the link), or undefined for a network
 * error. The answer of a redirect is opaque, so the signed link never reaches the page.
 */
export async function probePdf(
  path: string,
): Promise<{ type: string; status: number } | undefined> {
  try {
    const response = await fetch(path, {
      redirect: 'manual',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    return { type: response.type, status: response.status };
  } catch {
    return undefined;
  }
}

/**
 * The result of a call of an edit route (R1-22). Not ok: the answer (status and code) for
 * editOutcomeOf, and the field issues of a 422 draft_invalid (else []).
 */
export type EditCall<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      answer: EditAnswer;
      issues: FieldIssue[];
      /** The IDs of the rules of a refusal not_eligible (R1-153). */
      rules?: string[];
    };

export interface EditOtpSent {
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

/** POST of an edit route with a JSON body; each answer that is not `success` is a refusal. */
async function editCall<T>(
  path: string,
  body: unknown,
  success: number,
  read: (answer: unknown) => T | null,
): Promise<EditCall<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { ok: false, answer: { network: true }, issues: [] };
  }
  const answer = await errorOf(res);
  if (res.status === success) {
    const value = read(answer);
    if (value !== null) return { ok: true, value };
  }
  const code = isObject(answer) && typeof answer.error === 'string' ? answer.error : null;
  return {
    ok: false,
    answer: { status: res.status === success ? 500 : res.status, code },
    issues: code === 'draft_invalid' ? (issuesOf(answer) ?? []) : [],
    ...(code === 'not_eligible' ? { rules: ruleIdsOf(answer) } : {}),
  };
}

function ruleIdsOf(body: unknown): string[] {
  if (!isObject(body) || !Array.isArray(body.rules)) return [];
  const rules: unknown[] = body.rules;
  return rules.filter((id) => typeof id === 'string');
}

/** POST /candidate/v1/drives/<code>/application/edit/otp with the body {} (R1-22). */
export function requestEditOtp(driveCode: string): Promise<EditCall<EditOtpSent>> {
  return editCall(`${draftPath(driveCode)}/edit/otp`, {}, 202, (answer) =>
    isObject(answer) &&
    typeof answer.expiresInSeconds === 'number' &&
    typeof answer.resendAfterSeconds === 'number'
      ? {
          expiresInSeconds: answer.expiresInSeconds,
          resendAfterSeconds: answer.resendAfterSeconds,
        }
      : null,
  );
}

/** The 2 OTP channels of the edit (R1-22, owner answer Q5 (b)). */
export type EditOtpChannel = 'sms' | 'email';

/** POST /candidate/v1/drives/<code>/application/edit/otp/verify with the channel and the code
 *  (R1-22). */
export function verifyEditOtp(
  driveCode: string,
  channel: EditOtpChannel,
  code: string,
): Promise<EditCall<{ verificationToken: string }>> {
  return editCall(`${draftPath(driveCode)}/edit/otp/verify`, { channel, code }, 200, (answer) =>
    isObject(answer) && typeof answer.verificationToken === 'string'
      ? { verificationToken: answer.verificationToken }
      : null,
  );
}

/** POST /candidate/v1/drives/<code>/application/edit: the save of an edit with the token of the
 *  SMS code and the token of the e-mail code (R1-22). */
export function saveEdit(
  driveCode: string,
  body: {
    version: number;
    changes: Record<string, unknown>;
    smsToken: string;
    emailToken: string;
  },
): Promise<EditCall<EditView>> {
  return editCall(
    `${draftPath(driveCode)}/edit`,
    {
      version: body.version,
      changes: body.changes,
      smsToken: body.smsToken,
      emailToken: body.emailToken,
    },
    200,
    parseEditView,
  );
}

/** A refusal of the edit itself for an upload call of the edit window (R1-85). */
export interface EditRefused {
  status: 'answer';
  answer: EditAnswer;
  /** The issues of a 422 draft_invalid (else []). */
  issues: FieldIssue[];
}

/** The refusals of an upload in the edit window that have a text of the upload step. */
const EDIT_UPLOAD_REFUSALS = [
  'document_not_needed',
  'too_many_uploads',
  'slot_not_found',
  'upload_expired',
] as const;

type EditUploadRefusal =
  | Exclude<UploadLinkResult, { status: 'ok' | 'refused' }>
  | { status: 'refused'; code: (typeof EDIT_UPLOAD_REFUSALS)[number] }
  | EditRefused;

export type EditUploadLinkResult = { status: 'ok'; link: UploadLink } | EditUploadRefusal;
export type EditUploadConfirmResult = { status: 'ok'; version: number } | EditUploadRefusal;

/** The result of an answer of an upload call of the edit window that is not a success. */
function editUploadRefusalOf(status: number, answer: unknown): EditUploadRefusal {
  if (status === 401) return { status: 'unauthorized' };
  const invalid = status === 422 ? invalidOf(answer) : undefined;
  if (invalid !== undefined) return { status: 'invalid', ...invalid };
  const refused = refusalOf(answer, EDIT_UPLOAD_REFUSALS);
  if (refused !== undefined) return { status: 'refused', code: refused };
  if (isUnavailable(status, answer)) return { status: 'unavailable' };
  const code = isObject(answer) && typeof answer.error === 'string' ? answer.error : '';
  if (!isEditRefusal(code)) return { status: 'failed' };
  return {
    status: 'answer',
    answer: { status, code },
    issues: code === 'draft_invalid' ? (issuesOf(answer) ?? []) : [],
  };
}

/** POST of an upload call of the edit window; `read` gives the value of the success status. */
async function editUploadCall<T>(
  path: string,
  body: unknown,
  success: number,
  read: (answer: unknown) => T | null,
): Promise<T | EditUploadRefusal> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { status: 'network' };
  }
  const answer = await errorOf(res);
  if (res.status === success) return read(answer) ?? { status: 'failed' };
  return editUploadRefusalOf(res.status, answer);
}

/** POST /candidate/v1/drives/<code>/application/edit/files: the link for 1 PUT of a document that
 *  the changes make necessary (R1-85). */
export function requestEditUploadLink(
  driveCode: string,
  edit: { version: number; changes: Record<string, unknown> },
  file: { slot: string; contentType: string; sizeBytes: number; sha256: string },
): Promise<EditUploadLinkResult> {
  return editUploadCall<EditUploadLinkResult>(
    `${draftPath(driveCode)}/edit/files`,
    {
      version: edit.version,
      changes: edit.changes,
      slot: file.slot,
      contentType: file.contentType,
      sizeBytes: file.sizeBytes,
      sha256: file.sha256,
    },
    201,
    (answer) => {
      if (!isUploadLink(answer)) return null;
      const { uploadId, slot, method, url, headers, expiresAt } = answer;
      return { status: 'ok', link: { uploadId, slot, method, url, headers, expiresAt } };
    },
  );
}

/** POST .../application/edit/files/<uploadId>/confirm with the version of the application (R1-85). */
export function confirmEditUpload(
  driveCode: string,
  uploadId: string,
  version: number,
): Promise<EditUploadConfirmResult> {
  return editUploadCall<EditUploadConfirmResult>(
    `${draftPath(driveCode)}/edit/files/${encodeURIComponent(uploadId)}/confirm`,
    { version },
    200,
    (answer) => {
      const view = parseEditView(answer);
      return view === null ? null : { status: 'ok', version: view.version };
    },
  );
}
