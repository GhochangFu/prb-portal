// The pure functions of the duplicate-check pages (R1-26, design §7, §11.2 item 6): the query of the
// queue page and of the admin group, the links, the controls of the pair page, the rows of the pair
// table, the notices and the words. The admin group checks each value and each permission again:
// these functions only decide what the page shows and when it calls the admin group. No
// 'server-only': the client form uses these functions. It imports no .server module as a value.
import { allows } from '@prb/staff/catalogue';
import { formatNumber } from '@prb/ui';
import { MONTHS } from './audit-view';
import { reasonError } from './drive-view';
import { DUPLICATE_TEXT, wordOf } from './messages';
import { grantsOf, langOf, type MeLike } from './navigation';

export { REASON_MAX, reasonError } from './drive-view';

export const DUPLICATE_ACTIONS = ['confirm', 'refuse', 'unlink'] as const;
export type DuplicateAction = (typeof DUPLICATE_ACTIONS)[number];

/** The reason codes of an unlink: the list UNLINK_REASON_CODES of @prb/duplicates (a test checks it). */
export const UNLINK_CODES = [
  'different_person',
  'wrong_decision',
  'data_entry_error',
  'other',
] as const;

export const ENTRY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type FormErrorCode = 'reason_code_invalid' | 'reason_required' | 'reason_too_long';
const FORM_ERRORS: readonly FormErrorCode[] = [
  'reason_code_invalid',
  'reason_required',
  'reason_too_long',
];

export const DUPLICATE_NOTICES = [
  'confirmed',
  'refused',
  'unlinked',
  'unlinked-still-linked',
  'already-decided',
  'not-linked',
] as const;
export type DuplicateNoticeKey = (typeof DUPLICATE_NOTICES)[number];

export interface QueueAccountView {
  registrationNo: string;
  name: string;
  fatherName: string | null;
  motherName: string | null;
}

export interface DuplicateQueueAnswer {
  items: {
    id: string;
    status: string;
    detectedAt: string;
    score: number;
    accounts: [QueueAccountView, QueueAccountView];
  }[];
  nextCursor: string | null;
  total: number;
  drives: string[];
}

export interface DuplicatePairAnswer {
  id: string;
  status: string;
  detectedAt: string;
  score: number;
  fields: { name: boolean; dateOfBirth: boolean; fatherName: boolean; motherName: boolean };
  accounts: [
    QueueAccountView & { dateOfBirth: string },
    QueueAccountView & { dateOfBirth: string },
  ];
  decision: {
    decision: string;
    reason: string | null;
    decidedAt: string;
    decidedBy: { name: string };
  } | null;
  unlink: {
    reasonCode: string;
    reason: string;
    unlinkedAt: string;
    unlinkedBy: { name: string };
  } | null;
}

// ---- The query of the queue page (planner decision D11). ----

const STATUSES = ['open', 'duplicate', 'not_duplicate'] as const;
const AGES = ['7', '30'] as const;
// The form of a drive code (the rule of the admin group) and of a cursor of the admin group.
const DRIVE = /^[a-z][a-z0-9_]{0,52}$/;
const CURSOR = /^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/;

export interface QueuePageQuery {
  status: 'open' | 'duplicate' | 'not_duplicate';
  drive: string | null;
  age: '7' | '30' | null;
  cursor: string | null;
}

type Params = Record<string, string | string[] | undefined>;

// The 1 value of a key: '' and no value are null; a key given 2 times is an error (undefined).
function single(params: Params, key: string): string | null | undefined {
  const value = params[key];
  if (Array.isArray(value)) return value.length === 1 ? (value[0] ?? null) || null : undefined;
  return value === undefined || value === '' ? null : value;
}

function oneOf<T extends string>(list: readonly T[], value: string): T | undefined {
  return list.find((known) => known === value);
}

/**
 * The values of the query of /duplicates and the query of the list route of the admin group, or
 * the filter error. An empty value is "any". A key that is not known is ignored and not sent.
 */
export function queueQuery(
  params: Params,
): { page: QueuePageQuery; api: Record<string, string> } | { error: string } {
  const bad = { error: DUPLICATE_TEXT.badFilter };
  const rawStatus = single(params, 'status');
  const drive = single(params, 'drive');
  const rawAge = single(params, 'age');
  const cursor = single(params, 'cursor');
  if (rawStatus === undefined || drive === undefined || rawAge === undefined) return bad;
  if (cursor === undefined) return bad;
  const status = rawStatus === null ? 'open' : oneOf(STATUSES, rawStatus);
  const age = rawAge === null ? null : oneOf(AGES, rawAge);
  if (status === undefined || age === undefined) return bad;
  if (drive !== null && !DRIVE.test(drive)) return bad;
  if (cursor !== null && !CURSOR.test(cursor)) return bad;
  const api: Record<string, string> = { status };
  if (drive !== null) api.drive = drive;
  if (age !== null) api.olderThanDays = age;
  if (cursor !== null) api.cursor = cursor;
  return { page: { status, drive, age, cursor }, api };
}

/** The link of the queue page: '/duplicates' for the default filter and no cursor. */
export function queueHref(
  page: Pick<QueuePageQuery, 'status' | 'drive' | 'age'>,
  cursor?: string | null,
): string {
  const query = new URLSearchParams();
  if (page.status === 'open' && page.drive === null && page.age === null && !cursor) {
    return '/duplicates';
  }
  query.set('status', page.status);
  if (page.drive !== null) query.set('drive', page.drive);
  if (page.age !== null) query.set('age', page.age);
  if (cursor) query.set('cursor', cursor);
  return `/duplicates?${query.toString()}`;
}

/**
 * The link "Back to the queue" (planner decision D15): the queue page of the Referer when its path
 * is /duplicates and its query is valid (the link is made from the parsed values, never from the
 * raw text); else '/duplicates'.
 */
export function backHref(referer: string | null): string {
  if (referer === null) return '/duplicates';
  let url: URL;
  try {
    url = new URL(referer);
  } catch {
    return '/duplicates';
  }
  if (url.pathname !== '/duplicates') return '/duplicates';
  const params: Params = {};
  for (const key of new Set(url.searchParams.keys())) params[key] = url.searchParams.getAll(key);
  for (const [key, values] of Object.entries(params)) {
    if (Array.isArray(values) && values.length === 1) params[key] = values[0];
  }
  const query = queueQuery(params);
  return 'page' in query ? queueHref(query.page, query.page.cursor) : '/duplicates';
}

// ---- The pair page. ----

/**
 * The action forms of the pair page: `confirm` and `refuse` for an open pair and duplicate.check;
 * `unlink` for a linked pair and duplicate.unlink (allows() of @prb/staff, target `all`). The
 * admin group checks each action again.
 */
export function pairActions(me: MeLike | undefined, status: string): DuplicateAction[] {
  if (me === undefined) return [];
  const grants = grantsOf(me);
  if (status === 'open') {
    return allows(me.role, grants, 'duplicate.check', { kind: 'all' }) ? ['confirm', 'refuse'] : [];
  }
  if (status === 'duplicate') {
    return allows(me.role, grants, 'duplicate.unlink', { kind: 'all' }) ? ['unlink'] : [];
  }
  return [];
}

export interface PairCell {
  text: string;
  lang?: 'bn';
}

export interface PairRow {
  key: 'registrationNo' | 'name' | 'dateOfBirth' | 'fatherName' | 'motherName';
  label: string;
  cells: [PairCell, PairCell];
  match: string;
}

// A cell of a value: a plain text, with the language mark of a Bengali text.
function cellOf(value: string | null): PairCell {
  if (value === null) return { text: DUPLICATE_TEXT.notGiven };
  const lang = langOf(value);
  return lang === undefined ? { text: value } : { text: value, lang };
}

/** The 5 rows of the pair table: the registration number and the 4 fields of the match rule. */
export function pairRows(pair: DuplicatePairAnswer): PairRow[] {
  const [a, b] = pair.accounts;
  const matchWord = (match: boolean): string => (match ? DUPLICATE_TEXT.yes : DUPLICATE_TEXT.no);
  return [
    {
      key: 'registrationNo',
      label: DUPLICATE_TEXT.registrationNo,
      cells: [cellOf(a.registrationNo), cellOf(b.registrationNo)],
      match: DUPLICATE_TEXT.notCompared,
    },
    {
      key: 'name',
      label: DUPLICATE_TEXT.name,
      cells: [cellOf(a.name), cellOf(b.name)],
      match: matchWord(pair.fields.name),
    },
    {
      key: 'dateOfBirth',
      label: DUPLICATE_TEXT.dateOfBirth,
      cells: [cellOf(formatBirthDate(a.dateOfBirth)), cellOf(formatBirthDate(b.dateOfBirth))],
      match: matchWord(pair.fields.dateOfBirth),
    },
    {
      key: 'fatherName',
      label: DUPLICATE_TEXT.fatherName,
      cells: [cellOf(a.fatherName), cellOf(b.fatherName)],
      match: matchWord(pair.fields.fatherName),
    },
    {
      key: 'motherName',
      label: DUPLICATE_TEXT.motherName,
      cells: [cellOf(a.motherName), cellOf(b.motherName)],
      match: matchWord(pair.fields.motherName),
    },
  ];
}

// ---- The answer of an action. ----

export type DuplicateOutcome =
  | { kind: 'notice'; notice: DuplicateNoticeKey }
  | { kind: 'form-error'; error: FormErrorCode }
  | { kind: 'session-ended' }
  | { kind: 'no-access' }
  | { kind: 'not-found' }
  | { kind: 'failed' };

function errorCodeOf(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { error } = body as { error?: unknown };
  return typeof error === 'string' ? error : undefined;
}

/** What the console shows after an answer of the admin group to an action. */
export function duplicateNotice(
  action: DuplicateAction,
  answer: { status: number; body: unknown } | { network: true },
): DuplicateOutcome {
  if (!('status' in answer)) return { kind: 'failed' };
  const { status, body } = answer;
  if (status === 200) {
    if (action === 'confirm') return { kind: 'notice', notice: 'confirmed' };
    if (action === 'refuse') return { kind: 'notice', notice: 'refused' };
    const stillLinked =
      typeof body === 'object' && body !== null
        ? (body as { stillLinked?: unknown }).stillLinked === true
        : false;
    return { kind: 'notice', notice: stillLinked ? 'unlinked-still-linked' : 'unlinked' };
  }
  if (status === 401) return { kind: 'session-ended' };
  if (status === 403) return { kind: 'no-access' };
  if (status === 404) return { kind: 'not-found' };
  const code = errorCodeOf(body);
  if (status === 409 && code === 'duplicate_already_decided') {
    return { kind: 'notice', notice: 'already-decided' };
  }
  if (status === 409 && code === 'duplicate_not_linked') {
    return { kind: 'notice', notice: 'not-linked' };
  }
  const formError = code === undefined ? undefined : oneOf(FORM_ERRORS, code);
  if (status === 422 && formError !== undefined) return { kind: 'form-error', error: formError };
  return { kind: 'failed' };
}

/** The text of a form error. */
export function formErrorText(error: FormErrorCode): string {
  switch (error) {
    case 'reason_code_invalid':
      return DUPLICATE_TEXT.selectReasonCode;
    case 'reason_required':
      return DUPLICATE_TEXT.enterReason;
    case 'reason_too_long':
      return DUPLICATE_TEXT.reasonTooLong;
  }
}

/** The notice of the query of a pair page: only a key of the closed list DUPLICATE_NOTICES. */
export function readPairNotice(params: Params): DuplicateNoticeKey | undefined {
  const value = single(params, 'notice');
  return typeof value === 'string' ? oneOf(DUPLICATE_NOTICES, value) : undefined;
}

/**
 * The form error of the query of a pair page (planner decision D13): `form` from the closed list
 * of the actions and `error` 1 or 2 times, each a different code of the closed list. Another
 * query: undefined.
 */
export function readFormError(
  params: Params,
): { form: DuplicateAction; errors: FormErrorCode[] } | undefined {
  const formValue = single(params, 'form');
  const form = typeof formValue === 'string' ? oneOf(DUPLICATE_ACTIONS, formValue) : undefined;
  if (form === undefined) return undefined;
  const raw = params.error;
  const values = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  if (values.length < 1 || values.length > 2 || new Set(values).size !== values.length) {
    return undefined;
  }
  const errors: FormErrorCode[] = [];
  for (const value of values) {
    const error = oneOf(FORM_ERRORS, value);
    if (error === undefined) return undefined;
    errors.push(error);
  }
  return { form, errors };
}

// ---- The words and the formats. ----

/** The word of the state of a pair; `not_duplicate` after an unlink has its own word. */
export function stateWord(status: string, unlinked?: boolean): string {
  if (status === 'not_duplicate' && unlinked === true) return DUPLICATE_TEXT.unlinkedWord;
  return wordOf(DUPLICATE_TEXT.stateWords, status, DUPLICATE_TEXT.unknown);
}

export function decisionWord(decision: string): string {
  return wordOf(DUPLICATE_TEXT.decisionWords, decision, DUPLICATE_TEXT.unknown);
}

export function reasonCodeWord(code: string): string {
  return wordOf(DUPLICATE_TEXT.reasonCodeWords, code, DUPLICATE_TEXT.unknown);
}

const BIRTH_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** '2003-08-14' -> '14 Aug 2003'. A text of another form shows as it is. */
export function formatBirthDate(value: string): string {
  const match = BIRTH_DATE.exec(value);
  const month = match === null ? undefined : MONTHS[Number(match[2]) - 1];
  if (match === null || month === undefined) return value;
  return `${String(Number(match[3]))} ${month} ${match[1] ?? ''}`;
}

/** '92 of 100'. */
export function scoreText(score: number): string {
  return DUPLICATE_TEXT.scoreOf(String(score));
}

/** The count of the pairs that match the filter, with the Indian digit groups. */
export function countText(total: number): string {
  return DUPLICATE_TEXT.count(formatNumber(total), total === 1);
}

/** The error of a reason code of the unlink form: only a code of the closed list is valid. */
export function reasonCodeError(code: string): 'reason_code_invalid' | null {
  return (UNLINK_CODES as readonly string[]).includes(code) ? null : 'reason_code_invalid';
}

/**
 * The errors of an action form before the submit, in the order of the fields: the reason code (the
 * unlink only, the closed list), then the reason. An empty list: the form can go.
 */
export function pairFormErrors(
  action: DuplicateAction,
  reasonCode: string,
  reason: string,
): FormErrorCode[] {
  const errors: FormErrorCode[] = [];
  if (action === 'unlink') {
    const codeError = reasonCodeError(reasonCode);
    if (codeError !== null) errors.push(codeError);
  }
  const error = reasonError(reason);
  if (error !== null) errors.push(error);
  return errors;
}
