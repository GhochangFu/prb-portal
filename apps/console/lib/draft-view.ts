// The pure functions of the configuration drafts (R1-108): the types of the answers, the names and
// the values of the form fields, the field and the text of a check error, the form errors before
// the call, and the outcome of an answer of the admin group. The admin group checks each value and
// each permission again. No 'server-only': the client forms use these functions. It imports no
// .server module as a value, and it makes no HTML.
//
// The names of the form fields (the ID of an input is its name):
//   start        drive, version (hidden), driveCode
//   names        names-nameEn, names-nameBn, names-advertisementNo
//   dates        dates-opensAt, dates-closesAt, dates-ageReferenceDate-day|-month|-year
//   edit-window  edit-window-enabled ('true' or 'false'), -opensAt, -closesAt, -maxEdits
//   posts        rows (hidden, 0 to 60), step, post-<i>-from (hidden), -code, -nameEn, -nameBn, -total
//   fees         rows (hidden, 1 to 200), fees-enabled ('true' or 'false'), fees-chargePaise,
//                fee-<i>-id (hidden), -applicationFee, -processingCharge
//   seat-matrix  see seat-form.ts
//   accept       id (many values), shown (hidden, many values), step (selected or all), reason
//   send         reason, code
//   cancel       requestId (hidden)
//   next-version none
//   discard      reason
// Each form has the hidden action and token, and each form but the start the hidden revision.
import { formatNumber, formatPaise } from '@prb/ui';
import type { PostAnswer, SeatMatrixView } from './admin-api.server';
import { DRAFT_TEXT } from './draft-messages';
import { formatIstDateTime } from './drive-view';
import type { MeLike } from './navigation';

export const DRAFT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DRAFT_ACTIONS = [
  'start',
  'names',
  'dates',
  'edit-window',
  'posts',
  'fees',
  'seat-matrix',
  'accept',
  'send',
  'cancel',
  'next-version',
  'discard',
] as const;
export type DraftAction = (typeof DRAFT_ACTIONS)[number];

/** The most rows of the posts form and of the fees form (the limits of the admin group). */
export const POST_ROWS_MAX = 60;
export const FEE_ROWS_MAX = 200;

// ---- The answers of the admin group. ----

interface Names {
  en: string;
  bn: string;
}

/** name: '' for an ID with no account. */
export interface DraftPerson {
  id: string;
  name: string;
}

export interface DraftSummary {
  id: string;
  driveCode: string;
  version: number;
  state: 'open' | 'sent' | 'recorded' | 'discarded';
  revision: number;
  names: Names;
  source: { driveCode: string; version: number };
  createdBy: DraftPerson;
  createdAt: string;
  updatedBy: DraftPerson;
  updatedAt: string;
}

export interface DraftBasic {
  names: Names;
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  ageReferenceDate: string;
  editWindow: {
    opensAt: string;
    closesAt: string;
    maxEdits: number | null;
    fieldCount: number;
  } | null;
  posts: { code: string; nameEn: string; nameBn: string; total: number | null }[];
  /** The post of each entry of the seat matrix, in the file order. null: no list of entries. */
  seatMatrixPosts: string[] | null;
  esahaj: { enabled: boolean; chargePaise: number | null };
  feeRows: {
    id: string;
    applicationFee: number | null;
    processingCharge: number | null;
    hasRule: boolean;
  }[];
}

export interface DraftOtherParts {
  ageBands: {
    id: string;
    minYears: number | null;
    maxYears: number | null;
    hasCondition: boolean;
  }[];
  eligibilityRules: { id: string; hasCondition: boolean }[];
  sections: { id: string; title: Names }[];
  fields: {
    id: string;
    section: string;
    type: string;
    required: boolean;
    label: Names;
    notFuture?: true;
  }[];
  documents: { id: string; label: Names; caption?: Names; note?: Names; details?: string[] }[];
  declarations: { id: string; en: string; bn: string }[];
  /** null: no matrix, or the configuration does not load. */
  seatMatrix: SeatMatrixView | null;
  seatMatrixState: 'none' | 'shown' | 'hidden_by_errors';
}

/** The newest request of a draft (a send). resultCode can be a code that this console does not know. */
export interface SendRequest {
  id: string;
  state: 'queued' | 'running' | 'recorded' | 'refused' | 'failed' | 'cancelled';
  version: number;
  requestedBy: DraftPerson;
  requestedAt: string;
  finishedAt: string | null;
  resultCode: string | null;
  expectedVersion: number | null;
  /** The version is recorded, also when the request still waits: nobody can cancel the send. */
  versionStored: boolean;
}

/** The answer of GET /admin/v1/drive-drafts: the open and the sent drafts, the newest change first. */
export interface DraftList {
  drafts: DraftSummary[];
}

/** The answer of GET /admin/v1/drive-drafts/:id. */
export interface DraftView extends DraftSummary {
  writers: DraftPerson[];
  basic: DraftBasic;
  otherParts: DraftOtherParts;
  warnings: { code: 'closes_in_past' | 'edit_window_no_fields' | 'source_years' }[];
  request: SendRequest | null;
  /** The state of the database of the drive. */
  database: 'none' | 'creating' | 'ready' | 'failed';
  /** A recorded version of the drive code that this draft does not contain. */
  newerVersion: number | null;
}

/** A value of an expected result that the draft changes. */
type ResultValue =
  string | number | boolean | null | ResultValue[] | { [key: string]: ResultValue };

/** The answer of GET /admin/v1/drive-drafts/:id/results. */
export interface DraftResultsView {
  revision: number;
  total: number;
  gaps: number;
  /** null: the draft has errors or gaps, so nothing can be accepted. */
  changed:
    | {
        id: string;
        note: string;
        changes: ResultChange[];
      }[]
    | null;
}

export interface ResultChange {
  path: string;
  old: ResultValue;
  new: ResultValue;
}

export interface CheckError {
  source: 'config' | 'candidates' | 'openPoints';
  path: string;
  code: string;
  params: Record<string, string | number>;
}

/** The answer of GET /admin/v1/drive-drafts/:id/check. */
export interface DraftCheckView {
  id: string;
  revision: number;
  status: 'passed' | 'failed' | 'invalid_config' | 'invalid_file';
  contentHash: string | null;
  errors: CheckError[];
  candidates: { total: number; passed: number; failed: number; gaps: number };
  warnings: { code: 'same_application_prefix'; drive: string; prefix: string }[];
}

/**
 * true when the staff member can start, save and discard a draft (decision P2). A page uses it only
 * to choose its controls.
 */
export function canWriteDrafts(me: MeLike | undefined): boolean {
  return me?.role === 'super_admin';
}

/** The start page of a draft for a version. */
export function startHref(drive: string, version: string): string {
  return `/drives/config-drafts/new?drive=${encodeURIComponent(drive)}&version=${encodeURIComponent(version)}`;
}

// ---- The amounts, the numbers and the times. ----

const RUPEES = /^(0|[1-9][0-9]{0,6})(?:\.([0-9]{1,2}))?$/;
const PAISE_MAX = 100_000_000;

/** '150.5' -> 15050. The paise come from the 2 parts of the text, never from a float. */
export function rupeesToPaise(text: string): { ok: true; paise: number } | { ok: false } {
  const match = RUPEES.exec(text);
  if (match === null) return { ok: false };
  const paise = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return paise > PAISE_MAX ? { ok: false } : { ok: true, paise };
}

/** 15050 -> '150.50', 15000 -> '150'. A value that is not a good amount shows as it is. */
export function paiseToRupees(paise: number): string {
  if (!Number.isInteger(paise) || paise < 0) return String(paise / 100);
  const rest = paise % 100;
  const rupees = String((paise - rest) / 100);
  return rest === 0 ? rupees : `${rupees}.${String(rest).padStart(2, '0')}`;
}

const NUMBER = /^-?(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/;

/**
 * The number of a typed text (decision P17); null for no text. A number that the rules refuse (-1,
 * 1.5) goes to the admin group as typed, and the check shows its error.
 */
export function numberOfText(text: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, value: null };
  return NUMBER.test(trimmed) ? { ok: true, value: Number(trimmed) } : { ok: false };
}

/** The value of a datetime-local input with the seconds; '' for a text that is not an IST time. */
export function istInputOf(stored: string): string {
  return /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\+05:30$/.exec(stored)?.[1] ?? '';
}

/** The stored time of an input. A text that is not a time goes as typed: the check refuses it. */
export function istStoredOf(input: string): string {
  const text = input.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return `${text}:00+05:30`;
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(text) ? `${text}+05:30` : text;
}

/** true for a day of the calendar: Date makes 2 March from 2024-02-31. */
export function isCalendarDay(value: string): boolean {
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

/** '1 March 2024, 12:00:01 am IST', or null for a stored text that is not an IST time. */
export function istTextOf(stored: string): string | null {
  if (istInputOf(stored) === '' || !isCalendarDay(stored.slice(0, 10))) return null;
  return Number.isNaN(Date.parse(stored)) ? null : formatIstDateTime(stored);
}

/** 'YYYY-MM-DD' of the 3 parts, each as typed; '' when the 3 parts are empty. */
export function dateOfParts(day: string, month: string, year: string): string {
  const two = (part: string): string =>
    /^\d$/.test(part.trim()) ? `0${part.trim()}` : part.trim();
  const parts = [year.trim(), two(month), two(day)];
  return parts.every((part) => part === '') ? '' : parts.join('-');
}

// ---- The rows of the forms. ----

export interface PostRowInput {
  /** The index of the row in the stored list; null: a new row. */
  from: number | null;
  code: string;
  nameEn: string;
  nameBn: string;
  total: number | null;
}

const INDEX = /^(0|[1-9][0-9]{0,2})$/;

/** The count of the hidden field `rows`, or undefined for a text that the form does not send. */
export function rowCountOf(text: string, min: number, max: number): number | undefined {
  if (!INDEX.test(text)) return undefined;
  const count = Number(text);
  return count >= min && count <= max ? count : undefined;
}

// The index of the row that the step removes, or undefined.
function removedRow(step: string): number | undefined {
  const index = /^remove-(0|[1-9][0-9]?)$/.exec(step)?.[1];
  return index === undefined ? undefined : Number(index);
}

/**
 * The rows of the posts form after its step: `save`, `add-row` (1 new row at the end) or
 * `remove-<i>`. undefined: a form that the page does not send. A total that is not a number is null
 * here: draftFormErrors() gives its error before the call.
 */
export function postRowsOf(form: (name: string) => string): PostRowInput[] | undefined {
  const count = rowCountOf(form('rows'), 0, POST_ROWS_MAX);
  if (count === undefined) return undefined;
  const step = form('step');
  const removed = removedRow(step);
  if (step !== 'save' && step !== 'add-row' && (removed === undefined || removed >= count)) {
    return undefined;
  }
  const rows: PostRowInput[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = (name: string): string => form(`post-${String(index)}-${name}`);
    const from = at('from');
    if (from !== '' && !/^(0|[1-9][0-9]?)$/.test(from)) return undefined;
    if (index === removed) continue;
    const total = numberOfText(at('total'));
    rows.push({
      from: from === '' ? null : Number(from),
      code: at('code'),
      nameEn: at('nameEn'),
      nameBn: at('nameBn'),
      total: total.ok ? total.value : null,
    });
  }
  if (step === 'add-row') rows.push({ from: null, code: '', nameEn: '', nameBn: '', total: null });
  return rows;
}

// ---- The fields and their labels. ----

/** names-nameEn, edit-window-maxEdits, post-3-total, fee-0-applicationFee, fees-chargePaise */
export const DRAFT_FIELD =
  /^(?:(?:names|dates|edit-window|fees)-[A-Za-z]{1,24}|(?:post|fee)-(?:[0-9]|[1-9][0-9]{1,2})-[A-Za-z]{1,24})$/;

const own = (map: object, key: string): string | undefined =>
  Object.hasOwn(map, key) ? (map as Record<string, string>)[key] : undefined;

/** 'post-1-total' -> 'Post 2: total'. Throws for a text that is not the name of a field. */
export function fieldLabel(field: string): string {
  if (DRAFT_FIELD.test(field)) {
    const row = /^(post|fee)-(\d+)-(.+)$/.exec(field);
    if (row === null) {
      const label = own(DRAFT_TEXT.labels, field);
      if (label !== undefined) return label;
    } else {
      const [, kind, index, name = ''] = row;
      const post = kind === 'post';
      const label = own(post ? DRAFT_TEXT.postLabels : DRAFT_TEXT.feeLabels, name);
      const rowText = post ? DRAFT_TEXT.postRow : DRAFT_TEXT.feeRow;
      if (label !== undefined) return rowText(Number(index) + 1, label);
    }
  }
  throw new Error('fieldLabel: not the name of a field');
}

// ---- The errors of the check. ----

export interface DraftFieldRef {
  form: DraftAction;
  /** The ID of the input. 'posts' is the section of the posts (an error of the whole list). */
  field: string;
}

const PATH_FIELDS: Readonly<Record<string, DraftFieldRef>> = {
  'names.en': { form: 'names', field: 'names-nameEn' },
  'names.bn': { form: 'names', field: 'names-nameBn' },
  advertisementNo: { form: 'names', field: 'names-advertisementNo' },
  opensAt: { form: 'dates', field: 'dates-opensAt' },
  closesAt: { form: 'dates', field: 'dates-closesAt' },
  ageReferenceDate: { form: 'dates', field: 'dates-ageReferenceDate-day' },
  'rules.age.referenceDate': { form: 'dates', field: 'dates-ageReferenceDate-day' },
  'editWindow.opensAt': { form: 'edit-window', field: 'edit-window-opensAt' },
  'editWindow.closesAt': { form: 'edit-window', field: 'edit-window-closesAt' },
  'editWindow.maxEdits': { form: 'edit-window', field: 'edit-window-maxEdits' },
  posts: { form: 'posts', field: 'posts' },
  'esahaj.enabled': { form: 'fees', field: 'fees-enabled' },
  'esahaj.chargePaise': { form: 'fees', field: 'fees-chargePaise' },
};
const POST_FIELDS: Readonly<Record<string, string>> = {
  code: 'code',
  'names.en': 'nameEn',
  'names.bn': 'nameBn',
  total: 'total',
};
const POST_PATH = /^posts\[(\d{1,3})\]\.(code|names\.en|names\.bn|total)$/;
const FEE_PATH = /^rules\.fee\.rows\[(\d{1,3})\]\.(applicationFee|processingCharge)$/;
// A save of the fees writes the e-Sahaj channel of each row, so its error goes to the charge.
const CHANNEL_PATH = /^rules\.fee\.rows\[(\d{1,3})\]\.channels(\.esahaj)?$/;
const MATRIX_PATH = /^seatMatrix\.posts\[(\d{1,3})\]\.vertical$/;

/**
 * The form and the input of an error of the check, or null: the error is not of the basic data, so
 * it goes to the general list. The rows are the rows of `basic`.
 */
export function fieldOfError(error: CheckError, basic: DraftBasic): DraftFieldRef | null {
  if (error.source !== 'config') return null;
  const { path, code } = error;
  if (Object.hasOwn(PATH_FIELDS, path)) return PATH_FIELDS[path] ?? null;
  const post = POST_PATH.exec(path);
  if (post !== null) {
    const [, index = '', key = ''] = post;
    if (Number(index) >= basic.posts.length) return null;
    return { form: 'posts', field: `post-${index}-${POST_FIELDS[key] ?? key}` };
  }
  const fee = FEE_PATH.exec(path);
  if (fee !== null) {
    const [, index = '', key = ''] = fee;
    return Number(index) < basic.feeRows.length
      ? { form: 'fees', field: `fee-${index}-${key}` }
      : null;
  }
  const channel = CHANNEL_PATH.exec(path);
  if (channel !== null) {
    if (Number(channel[1]) >= basic.feeRows.length) return null;
    return channel[2] === undefined && code !== 'esahaj_channel_mismatch'
      ? null
      : { form: 'fees', field: 'fees-chargePaise' };
  }
  // The entries of the matrix can have another order than the posts: the code names the post.
  const entry = code === 'seat_total_mismatch' ? MATRIX_PATH.exec(path)?.[1] : undefined;
  const postCode = entry === undefined ? undefined : basic.seatMatrixPosts?.[Number(entry)];
  if (postCode === undefined) return null;
  const row = basic.posts.findIndex((item) => item.code === postCode);
  return row === -1 ? null : { form: 'posts', field: `post-${String(row)}-total` };
}

// true for an error of the seat matrix: its own page corrects it.
const ofSeatMatrix = ({ source, path }: CheckError): boolean =>
  source === 'config' && /^seatMatrix(?:\.|$)/.test(path);

// true when a form of the page of the draft can correct the error.
function correctable({ source, path, code }: CheckError): boolean {
  if (source !== 'config') return false;
  if (Object.hasOwn(PATH_FIELDS, path) || POST_PATH.test(path) || FEE_PATH.test(path)) return true;
  const channel = CHANNEL_PATH.exec(path);
  return channel !== null && (channel[2] !== undefined || code === 'esahaj_channel_mismatch');
}

// The sentence for a value that is not valid: the rule of the field, when it has one.
function invalidValueText(path: string): string {
  const texts = DRAFT_TEXT.invalidValues;
  if (/^(posts\[\d+\]\.)?names\.(en|bn)$/.test(path)) return texts.name;
  if (path === 'advertisementNo') return texts.advertisementNo;
  if (path === 'editWindow.maxEdits') return texts.maxEdits;
  if (path === 'posts') return texts.posts;
  if (/^posts\[\d+\]\.code$/.test(path)) return texts.postCode;
  if (/^posts\[\d+\]\.total$/.test(path)) return texts.postTotal;
  if (FEE_PATH.test(path) || CHANNEL_PATH.test(path) || path === 'esahaj.chargePaise') {
    return texts.amount;
  }
  return DRAFT_TEXT.checkErrors.invalid_value;
}

// The sentence of an error of the seat matrix that has the code of another part.
function seatSentence({ path, code }: CheckError): string | undefined {
  const texts = DRAFT_TEXT.checkErrors;
  if (path === 'seatMatrix.horizontalKinds') return texts.seat_kinds;
  if (/^seatMatrix\.horizontalKinds\[\d+\]\.code$/.test(path)) {
    return code === 'duplicate_code' ? texts.seat_kind_double : texts.seat_kind_code;
  }
  if (/\.names\.(en|bn)$/.test(path)) {
    return code === 'invalid_value' ? DRAFT_TEXT.invalidValues.name : undefined;
  }
  if (code === 'missing') {
    return /\.vertical\./.test(path) ? texts.seat_missing : texts.seat_matrix;
  }
  if (code !== 'invalid_value') return undefined;
  return /\.vertical\..*\./.test(path) ? texts.seat_number : texts.seat_matrix;
}

/** The sentence of the code, with the values of the error. It names no place. */
export function checkSentence(error: CheckError): string {
  const { path, code, params } = error;
  const texts = DRAFT_TEXT.checkErrors;
  const seat = ofSeatMatrix(error) ? seatSentence(error) : undefined;
  if (seat !== undefined) return seat;
  const { max, expected, actual, post } = params;
  switch (code) {
    case 'invalid_value':
      return invalidValueText(path);
    case 'too_long':
      return typeof max === 'number' ? texts.too_long(formatNumber(max)) : texts.too_long_unknown;
    case 'seat_total_mismatch':
      return typeof expected === 'number' && typeof actual === 'number'
        ? texts.seat_total_mismatch(formatNumber(expected), formatNumber(actual))
        : texts.other;
    case 'seat_post_missing':
      return typeof post === 'string' ? texts.seat_post_missing(post) : texts.other;
    case 'horizontal_above_vertical':
    case 'horizontal_sum_above_vertical':
      return typeof max === 'number' ? texts[code](formatNumber(max)) : texts.other;
    case 'gender_split_mismatch':
      return typeof expected === 'number' && typeof actual === 'number'
        ? texts.gender_split_mismatch(formatNumber(expected), formatNumber(actual))
        : texts.other;
    case 'gender_split_partial':
    case 'seat_obc_form_mixed':
    case 'seat_obc_form_mismatch':
    case 'seat_obc_option_refused':
    case 'seat_post_unknown':
    case 'seat_post_duplicate':
    case 'unknown_horizontal_kind':
    case 'missing':
    case 'missing_label':
    case 'not_nfc':
    case 'invalid_date':
    case 'invalid_datetime':
    case 'invalid_timezone':
    case 'closes_before_opens':
    case 'edit_before_close':
    case 'reference_date_mismatch':
    case 'duplicate_code':
    case 'esahaj_channel_mismatch':
    case 'unknown_key':
    case 'unknown_code':
    case 'legacy_layout_overflow':
      return texts[code];
    default:
      return texts.other;
  }
}

/**
 * The text of an error of the check on the page of the draft. An error that no form of the console
 * corrects also has its place, for the technical person who must correct it.
 */
export function checkErrorText(error: CheckError): string {
  const sentence = checkSentence(error);
  if (correctable(error)) return sentence;
  if (ofSeatMatrix(error)) {
    // The sentence of the total is also at the total of the post, and it names the 2 places.
    return error.code === 'seat_total_mismatch' ? sentence : `${sentence} ${DRAFT_TEXT.seatPage}`;
  }
  const places = DRAFT_TEXT.errorPlaces;
  let place = '';
  if (error.source !== 'config') place = places[error.source];
  else if (error.path !== '') place = places.config(error.path);
  return `${place}${sentence} ${DRAFT_TEXT.technicalPerson}`;
}

/** An error of the check at its input. label: the name of the input, with its row. */
export interface PlacedError extends DraftFieldRef {
  label: string;
  text: string;
}
export interface PlacedErrors {
  fields: PlacedError[];
  /** The errors that no form of the page corrects. */
  general: string[];
}

// The order of the inputs on the page, after the form and the row.
const INPUT_ORDER = [
  'enabled',
  'chargePaise',
  'opensAt',
  'closesAt',
  'ageReferenceDate',
  'maxEdits',
  'code',
  'total',
  'nameEn',
  'nameBn',
  'advertisementNo',
  'applicationFee',
  'processingCharge',
];

function positionOf({ form, field }: DraftFieldRef): number {
  const row = /^(?:post|fee)-(\d+)-/.exec(field)?.[1];
  const input = INPUT_ORDER.findIndex((name) => field.includes(`-${name}`));
  return (
    DRAFT_ACTIONS.indexOf(form) * 1_000_000 +
    (row === undefined ? 0 : Number(row) + 1) * 100 +
    input
  );
}

/** Each error of the check 1 time, at its input in the order of the page or in the general list. */
export function placedErrors(errors: readonly CheckError[], basic: DraftBasic): PlacedErrors {
  const fields = new Map<string, PlacedError>();
  const general = new Set<string>();
  for (const error of errors) {
    const target = fieldOfError(error, basic);
    const text = checkErrorText(error);
    if (target === null) {
      general.add(text);
      continue;
    }
    // 'posts' is the section, and the date has 3 inputs with 1 label.
    const label =
      target.field === 'posts'
        ? DRAFT_TEXT.postsHeading
        : fieldLabel(target.field.replace(/-day$/, ''));
    fields.set(`${target.field} ${text}`, { ...target, label, text });
  }
  return {
    fields: [...fields.values()].sort((a, b) => positionOf(a) - positionOf(b)),
    general: [...general],
  };
}

// ---- The errors of a form before the call, and the values of the plain page. ----

export type DraftFormErrorCode = Exclude<keyof typeof DRAFT_TEXT.formErrors, 'no_result'>;
export interface DraftFormError {
  field: string;
  error: DraftFormErrorCode;
}

type Fields = Record<string, string>;

/**
 * 1 entry for each value that the console cannot send: an amount or a text that is not a number.
 * Each other value goes as typed (decision P14). A row that the step removes has no error.
 */
export function draftFormErrors(action: DraftAction, fields: Fields): DraftFormError[] {
  const errors: DraftFormError[] = [];
  const amount = (field: string): void => {
    const text = fields[field];
    if (text !== undefined && !rupeesToPaise(text.trim()).ok) {
      errors.push({ field, error: 'amount_invalid' });
    }
  };
  const number = (field: string): void => {
    if (!numberOfText(fields[field] ?? '').ok) errors.push({ field, error: 'not_a_number' });
  };
  if (action === 'fees') {
    for (let index = 0; index < FEE_ROWS_MAX; index += 1) {
      amount(`fee-${String(index)}-applicationFee`);
      amount(`fee-${String(index)}-processingCharge`);
    }
    amount('fees-chargePaise');
  }
  if (action === 'edit-window' && fields['edit-window-enabled'] !== 'false') {
    number('edit-window-maxEdits');
  }
  if (action === 'posts') {
    const removed = removedRow(fields.step ?? '');
    for (let index = 0; index < POST_ROWS_MAX; index += 1) {
      if (index !== removed) number(`post-${String(index)}-total`);
    }
  }
  return errors;
}

export interface TypedRow {
  label: string;
  present: string | null;
  typed: string;
}

/**
 * The rows of valuesPage: each field of the form with the typed text and the present value of the
 * draft (null: basic is null). The posts are in the order of the rows, and a stored post after the
 * last typed row is there too. The ID of a fee row finds its stored row. A time shows as in its input.
 */
export function typedRows(
  action: DraftAction,
  fields: Fields,
  basic: DraftBasic | null,
): TypedRow[] {
  const typed = (name: string): string => fields[name] ?? '';
  const row = (field: string, present: string, text = typed(field)): TypedRow => ({
    label: fieldLabel(field),
    present: basic === null ? null : present,
    typed: text,
  });
  const time = (stored: string | undefined): string =>
    stored === undefined ? '' : istInputOf(stored) || stored;
  const yesNo = (value: boolean | undefined): string =>
    value === true ? DRAFT_TEXT.yes : DRAFT_TEXT.no;
  const numberText = (value: number | null | undefined): string => String(value ?? '');
  const rupees = (value: number | null | undefined): string =>
    typeof value === 'number' ? paiseToRupees(value) : '';

  switch (action) {
    case 'start':
      return [{ label: DRAFT_TEXT.driveCode, present: null, typed: typed('driveCode') }];
    case 'discard':
      return [{ label: DRAFT_TEXT.reason, present: null, typed: typed('reason') }];
    case 'send':
      // Never the typed code.
      return [{ label: DRAFT_TEXT.reason, present: null, typed: typed('reason') }];
    case 'accept':
      return [
        { label: DRAFT_TEXT.reason, present: null, typed: typed('reason') },
        { label: DRAFT_TEXT.acceptedResults, present: null, typed: typed('results') },
      ];
    case 'seat-matrix': // seatRows() of seat-form.ts
    case 'cancel':
    case 'next-version':
      return [];
    case 'names':
      return [
        row('names-nameEn', basic?.names.en ?? ''),
        row('names-nameBn', basic?.names.bn ?? ''),
        row('names-advertisementNo', basic?.advertisementNo ?? ''),
      ];
    case 'dates': {
      const date = 'dates-ageReferenceDate';
      const parts = ['day', 'month', 'year'].map((part) => typed(`${date}-${part}`));
      return [
        row('dates-opensAt', time(basic?.opensAt)),
        row('dates-closesAt', time(basic?.closesAt)),
        row(
          date,
          basic?.ageReferenceDate ?? '',
          dateOfParts(...(parts as [string, string, string])),
        ),
      ];
    }
    case 'edit-window': {
      const window = basic?.editWindow ?? undefined;
      const enabled = 'edit-window-enabled';
      return [
        row(enabled, yesNo(window !== undefined), yesNo(typed(enabled) === 'true')),
        row('edit-window-opensAt', time(window?.opensAt)),
        row('edit-window-closesAt', time(window?.closesAt)),
        row('edit-window-maxEdits', numberText(window?.maxEdits)),
      ];
    }
    case 'posts': {
      const count = rowCountOf(typed('rows'), 0, POST_ROWS_MAX) ?? 0;
      const length = Math.max(count, basic?.posts.length ?? 0);
      return Array.from({ length }, (_, index) => {
        const stored = basic?.posts[index];
        const at = `post-${String(index)}`;
        return [
          row(`${at}-code`, stored?.code ?? ''),
          row(`${at}-nameEn`, stored?.nameEn ?? ''),
          row(`${at}-nameBn`, stored?.nameBn ?? ''),
          row(`${at}-total`, numberText(stored?.total)),
        ];
      }).flat();
    }
    case 'fees': {
      const length = rowCountOf(typed('rows'), 0, FEE_ROWS_MAX) ?? 0;
      const enabled = 'fees-enabled';
      return [
        row(enabled, yesNo(basic?.esahaj.enabled), yesNo(typed(enabled) === 'true')),
        row('fees-chargePaise', rupees(basic?.esahaj.chargePaise)),
        ...Array.from({ length }, (_, index) => {
          const at = `fee-${String(index)}`;
          const stored = basic?.feeRows.find((item) => item.id === typed(`${at}-id`));
          return [
            row(`${at}-applicationFee`, rupees(stored?.applicationFee)),
            row(`${at}-processingCharge`, rupees(stored?.processingCharge)),
          ];
        }).flat(),
      ];
    }
  }
}

// ---- The answer of an action, and the closed lists of the query. ----

export type DraftNoticeCode = keyof typeof DRAFT_TEXT.notices;
export type DraftRefusalCode = keyof typeof DRAFT_TEXT.refusals;
export type DraftStartErrorCode = keyof typeof DRAFT_TEXT.startErrors;

export type DraftOutcome =
  /** A start: the draft to open. */
  | { kind: 'open'; id: string; notice: 'started' | 'exists' }
  | { kind: 'start-error'; error: DraftStartErrorCode }
  | { kind: 'notice'; notice: DraftNoticeCode }
  /** 409 config_draft_changed. */
  | { kind: 'conflict' }
  /** The admin group did not accept the values: the page shows them (decision P17). */
  | { kind: 'refused'; refusal?: DraftRefusalCode }
  /** 403 second_factor_required: the last code is too old. */
  | { kind: 'code-needed' }
  | { kind: 'session-ended' }
  | { kind: 'no-access' }
  | { kind: 'not-found' }
  | { kind: 'failed'; status: 500 | 503 };

const START_ERRORS: Readonly<Record<string, DraftStartErrorCode>> = {
  '404 version_not_found': 'version_not_found',
  '409 drive_exists': 'drive_exists',
  '409 config_draft_open_limit': 'open_limit',
  '422 config_draft_code_invalid': 'code_invalid',
  '422 test_candidates_missing': 'test_candidates_missing',
  '429 config_draft_day_limit': 'day_limit',
};
// The refusals of a change that have a text of their own.
const REFUSALS: Readonly<Record<string, DraftRefusalCode>> = {
  '422 config_draft_not_acceptable': 'not_acceptable',
  '422 config_draft_result_unknown': 'result_unknown',
  '422 config_draft_not_passed': 'not_passed',
  '429 config_draft_send_limit': 'send_limit',
};
const CLOSED: Readonly<Record<string, DraftNoticeCode>> = {
  '409 config_draft_closed': 'closed',
  '409 config_draft_send_closed': 'send-closed',
  '409 config_draft_version_free': 'version-free',
  '409 drive_exists': 'drive-exists',
};
// The statuses of an admin group that is busy and of a gateway in front of it.
const NO_ANSWER = new Set([502, 503, 504]);
// 413: a posts form above the body limit of the admin group.
const REFUSED = new Set([400, 413, 422]);

function textOf(body: unknown, key: string): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

function opened(id: string | undefined, notice: 'started' | 'exists'): DraftOutcome {
  // The ID goes into a URL: only a UUID.
  return id !== undefined && DRAFT_ID.test(id)
    ? { kind: 'open', id: id.toLowerCase(), notice }
    : { kind: 'failed', status: 500 };
}

function startOutcome(status: number, body: unknown): DraftOutcome | undefined {
  if (status === 201) return opened(textOf(body, 'id'), 'started');
  const code = textOf(body, 'error') ?? '';
  if (status === 409 && code === 'config_draft_exists') {
    return opened(textOf(body, 'draftId'), 'exists');
  }
  // The hidden values are good here, so a 400 is a drive code that is too long.
  if (status === 400) return { kind: 'start-error', error: 'code_invalid' };
  const key = `${String(status)} ${code}`;
  const error = Object.hasOwn(START_ERRORS, key) ? START_ERRORS[key] : undefined;
  return error === undefined ? undefined : { kind: 'start-error', error };
}

function saveOutcome(
  action: Exclude<DraftAction, 'start'>,
  status: number,
  body: unknown,
): DraftOutcome | undefined {
  if (status === 200) {
    return { kind: 'notice', notice: action === 'discard' ? 'discarded' : `${action}-saved` };
  }
  // The code comes before the status: an old second factor is a 403, but not "no access".
  const key = `${String(status)} ${textOf(body, 'error') ?? ''}`;
  if (key === '403 second_factor_required') return { kind: 'code-needed' };
  if (key === '409 config_draft_changed') return { kind: 'conflict' };
  const notice = Object.hasOwn(CLOSED, key) ? CLOSED[key] : undefined;
  if (notice !== undefined) return { kind: 'notice', notice };
  const refusal = Object.hasOwn(REFUSALS, key) ? REFUSALS[key] : undefined;
  if (refusal !== undefined) return { kind: 'refused', refusal };
  return REFUSED.has(status) ? { kind: 'refused' } : undefined;
}

/** What the console shows after an answer of the admin group to an action. */
export function draftOutcome(action: DraftAction, answer: PostAnswer): DraftOutcome {
  if (!('status' in answer)) return { kind: 'failed', status: 503 };
  const { status, body } = answer;
  const known = action === 'start' ? startOutcome(status, body) : saveOutcome(action, status, body);
  if (known !== undefined) return known;
  if (status === 401) return { kind: 'session-ended' };
  if (status === 403) return { kind: 'no-access' };
  if (status === 404) return { kind: 'not-found' };
  return { kind: 'failed', status: NO_ANSWER.has(status) ? 503 : 500 };
}

type Params = Record<string, string | string[] | undefined>;

function keyOf<T extends string>(map: Readonly<Record<T, string>>, value: unknown): T | undefined {
  return typeof value === 'string' && Object.hasOwn(map, value) ? (value as T) : undefined;
}

/** The notice of the query of a page: only a key of the closed list. */
export function readDraftNotice(params: Params): DraftNoticeCode | undefined {
  return keyOf(DRAFT_TEXT.notices, params.notice);
}

/** The error of the query of the start page: only a key of the closed list. */
export function readDraftStartError(params: Params): DraftStartErrorCode | undefined {
  return keyOf(DRAFT_TEXT.startErrors, params.error);
}

// ---- The changed results. ----

/** The admin group takes this number of results in 1 accept. */
export const RESULTS_MAX = 1000;

// A value as text: 'ruleId: age, outcome: meets' for an entry, and '; ' between the entries.
function valueText(value: ResultValue): string {
  if (value === null) return DRAFT_TEXT.none;
  if (Array.isArray(value)) {
    return value.length === 0 ? DRAFT_TEXT.none : value.map(valueText).join('; ');
  }
  if (typeof value !== 'object') return String(value);
  const parts = Object.entries(value).map(([key, part]) =>
    typeof part === 'object' && part !== null
      ? `${key}: (${valueText(part)})`
      : `${key}: ${valueText(part)}`,
  );
  return parts.length === 0 ? DRAFT_TEXT.none : parts.join(', ');
}

/** A change of an expected result as texts. Of 2 lists with 1 length, only the entries that differ. */
export function resultChangeText({ path, old, new: next }: ResultChange): {
  label: string;
  text: string;
} {
  const label = own(DRAFT_TEXT.resultLabels, path) ?? path;
  const amount = path === 'fee.online' || path === 'fee.esahaj';
  const textOf = (value: ResultValue): string =>
    amount && typeof value === 'number' ? formatPaise(value) : valueText(value);
  let before = old;
  let after = next;
  if (Array.isArray(old) && Array.isArray(next) && old.length === next.length) {
    const differs = old.map((entry, i) => valueText(entry) !== valueText(next[i] ?? null));
    before = old.filter((_, i) => differs[i]);
    after = next.filter((_, i) => differs[i]);
    // 2 entries with the same text (a number and its text): the whole lists.
    if (before.length === 0) [before, after] = [old, next];
  }
  // No amount in the source or in the draft: the source had e-Sahaj off (rule R8).
  const oldText = amount && old === null ? DRAFT_TEXT.notTested : textOf(before);
  return { label, text: DRAFT_TEXT.resultChange(oldText, textOf(after)) };
}

/**
 * The reason of an accept or of a send as the admin group counts it: a line break or another
 * control character is 1 space (rule R24). The call has the reason as typed.
 */
export const oneLine = (reason: string): string =>
  reason.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();

// ---- The newest request of a draft. ----

/**
 * The title and the sentences of a request: the time of the send, the wait, and for a request that
 * was not recorded what happened, what to do next and who does it.
 */
export function requestText(request: SendRequest, now: Date): { title: string; texts: string[] } {
  const { state, requestedBy, requestedAt, resultCode, expectedVersion } = request;
  const name = requestedBy.name === '' ? DRAFT_TEXT.unknownPerson : requestedBy.name;
  const texts = [DRAFT_TEXT.requestSent(name, formatIstDateTime(requestedAt))];
  if (state === 'queued') {
    // Less than 0 when the clock of the console is behind the clock of the database.
    const minutes = Math.floor((now.getTime() - Date.parse(requestedAt)) / 60_000);
    texts.push(DRAFT_TEXT.requestWaits(minutes));
  }
  if (state === 'recorded') texts.push(DRAFT_TEXT.requestRecorded(request.version));
  if (state === 'refused' || state === 'failed') {
    const results: Readonly<Record<string, { what: string; next: string; who: string }>> =
      DRAFT_TEXT.requestResults;
    const result =
      resultCode !== null && Object.hasOwn(results, resultCode) ? results[resultCode] : undefined;
    if (result === undefined) {
      texts.push(DRAFT_TEXT.requestUnknown, DRAFT_TEXT.requestId(request.id));
    } else {
      texts.push(result.what);
      if (resultCode === 'version_gap' && expectedVersion !== null) {
        texts.push(DRAFT_TEXT.requestExpected(expectedVersion));
      }
      texts.push(result.next, DRAFT_TEXT.requestWho(result.who));
    }
    texts.push(DRAFT_TEXT.requestReopened);
  }
  return { title: DRAFT_TEXT.requestTitles[state], texts };
}
